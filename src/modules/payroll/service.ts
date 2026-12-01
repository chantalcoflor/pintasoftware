import "server-only";

import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { compareYmd, cutoffFor, cutoffFromCode, dayOfWeek, eachDay, toManilaYmd, type CutoffHalf, type Ymd } from "@/lib/dates";
import { notify } from "@/lib/notify";
import { postPayrollApproval, postPayrollPayment, reverseSource } from "@/modules/accounting/service";
import type { Prisma } from "@/generated/prisma/client";

import {
  COMPLIANT,
  LEGACY,
  computeCutoff,
  type CutoffResult,
  type EngineOptions,
  type PayProfileInput,
  type RateTables,
} from "./engine/cppmi";
import type { PagibigConfig, PhilhealthConfig, SssBracket, TaxBracket } from "./engine/contributions";

export class PayrollError extends Error {}

const ACTIVE = ["PROBATIONARY", "REGULAR", "CONTRACTUAL", "PROJECT_BASED"] as const;
const date = (d: Ymd) => new Date(`${d}T00:00:00Z`);
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

/** The typed attendance grid, per employee (CPPMI's attendance sheet). */
export interface AttendanceRow {
  hours: number;
  otHours: number;
  holidayHours: number;
  holidayWorkedHours: number;
  leaveHours: number;
  nightHours?: number;
  /** centavos */
  transpo: number;
  /** centavos: cash advance released this cut-off (adds to the ledger when paid) */
  caNew?: number;
  /** centavos; LEGACY only: the tax typed by hand */
  typedTax: number;
  /** pesos per hour; overrides the profile for this cut-off (mid-month rate change) */
  rate: number | null;
  /** true once HR edits the row; rebuilding from timesheets keeps edited rows */
  edited?: boolean;
  /** What the timesheets said, to highlight edited cells */
  base?: Partial<AttendanceRow>;
}

const BASE_KEYS = ["hours", "otHours", "holidayHours", "holidayWorkedHours", "leaveHours", "nightHours"] as const;
const baseOf = (r: AttendanceRow): Partial<AttendanceRow> => Object.fromEntries(BASE_KEYS.map((k) => [k, r[k] ?? 0]));
export type AttendanceGrid = Record<string, AttendanceRow>;

// ── Rates ───────────────────────────────────────────────────────────────────

/** Rate tables in force on `on` (latest effectiveFrom ≤ on). Never hard-coded. */
export async function rateTablesAt(on: Ymd): Promise<RateTables> {
  const d = date(on);
  const pick = <T extends { effectiveFrom: Date }>(rows: T[]) =>
    rows.filter((r) => r.effectiveFrom <= d).sort((a, b) => +b.effectiveFrom - +a.effectiveFrom)[0];
  const [contrib, tax, prem] = await Promise.all([
    db.contributionTable.findMany(),
    db.taxTable.findMany(),
    db.premiumRule.findMany({ where: { workType: { in: ["OVERTIME", "NIGHT_DIFF"] } } }),
  ]);
  const sss = pick(contrib.filter((c) => c.agency === "SSS"));
  const ph = pick(contrib.filter((c) => c.agency === "PHILHEALTH"));
  const hdmf = pick(contrib.filter((c) => c.agency === "PAGIBIG"));
  const semi = pick(tax.filter((t) => t.frequency === "SEMI_MONTHLY"));
  const monthly = pick(tax.filter((t) => t.frequency === "MONTHLY"));
  if (!sss || !ph || !hdmf || !semi || !monthly) throw new PayrollError(`Rate tables missing for ${on}. Add them in Payroll settings.`);
  const ot: Record<string, number> = {};
  let nd = 0;
  for (const p of prem.filter((r) => r.effectiveFrom <= d).sort((a, b) => +a.effectiveFrom - +b.effectiveFrom)) {
    if (p.workType === "OVERTIME") ot[p.dayType] = p.multiplierBps;
    else if (p.dayType === "ORDINARY") nd = p.multiplierBps;
  }
  return {
    sss: sss.brackets as unknown as SssBracket[],
    philhealth: ph.brackets as unknown as PhilhealthConfig,
    pagibig: hdmf.brackets as unknown as PagibigConfig,
    taxSemiMonthly: semi.brackets as unknown as TaxBracket[],
    taxMonthly: monthly.brackets as unknown as TaxBracket[],
    otMultiplierBps: ot,
    nightDiffBps: nd,
  };
}

async function setting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.setting.findUnique({ where: { key } });
  return (row?.value as T | undefined) ?? fallback;
}

export async function engineOptions(mode: "LEGACY" | "COMPLIANT"): Promise<EngineOptions> {
  if (mode === "LEGACY") return { ...LEGACY, legacyPhilhealthRateBps: await setting("payroll.legacyPhilhealthBps", 450) };
  const tax = await setting<string>("payroll.withholdingMethod", "PER_CUTOFF");
  return { ...COMPLIANT, tax: tax === "MONTHLY_IN_B" ? "MONTHLY_IN_B" : "PER_CUTOFF" };
}

// ── Periods ─────────────────────────────────────────────────────────────────

async function holidaysOf(year: number) {
  return db.holiday.findMany({ where: { date: { gte: date(`${year - 1}-12-01`), lte: date(`${year + 1}-01-31`) } } });
}

export async function ensurePeriod(year: number, month: number, half: CutoffHalf) {
  const hol = await holidaysOf(year);
  const c = cutoffFor(year, month, half, { holidays: hol.filter((h) => h.type === "REGULAR" || h.type === "SPECIAL_NON_WORKING").map((h) => ymdOf(h.date)) });
  return db.payrollPeriod.upsert({
    where: { code: c.code },
    create: { code: c.code, year, month, half, startDate: date(c.start), endDate: date(c.end), payDate: date(c.payDate) },
    update: {},
  });
}

// ── Attendance grid from timesheets ─────────────────────────────────────────

const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? 0 : Number(d));

export async function attendanceFromTimesheets(periodId: string, employeeIds: string[]): Promise<AttendanceGrid> {
  const period = await db.payrollPeriod.findUniqueOrThrow({ where: { id: periodId } });
  const start = ymdOf(period.startDate);
  const end = ymdOf(period.endDate);
  const [sheets, holidays] = await Promise.all([
    db.timesheet.findMany({ where: { employeeId: { in: employeeIds }, date: { gte: period.startDate, lte: period.endDate } } }),
    db.holiday.findMany({ where: { date: { gte: period.startDate, lte: period.endDate }, type: "REGULAR" } }),
  ]);
  const regular = new Set(holidays.map((h) => ymdOf(h.date)));
  const grid: AttendanceGrid = {};
  for (const id of employeeIds) {
    const mine = sheets.filter((s) => s.employeeId === id);
    const byDay = new Map(mine.map((s) => [ymdOf(s.date), s]));
    const row: AttendanceRow = { hours: 0, otHours: 0, holidayHours: 0, holidayWorkedHours: 0, leaveHours: 0, nightHours: 0, transpo: 0, caNew: 0, typedTax: 0, rate: null };
    for (const s of mine) {
      const d = ymdOf(s.date);
      if (regular.has(d)) row.holidayWorkedHours += num(s.hoursRegular);
      else row.hours += num(s.hoursRegular);
      row.otHours += num(s.hoursOT);
      row.leaveHours += num(s.hoursLeave);
      row.nightHours = (row.nightHours ?? 0) + num(s.hoursNight);
    }
    // Unworked regular holidays on a working day are paid (8 h)
    for (const d of eachDay(start, end)) {
      if (!regular.has(d) || dayOfWeek(d) === 0) continue;
      const s = byDay.get(d);
      if (!s || num(s.hoursRegular) === 0) row.holidayHours += 8;
    }
    row.base = baseOf(row);
    grid[id] = row;
  }
  return grid;
}

// ── Runs ────────────────────────────────────────────────────────────────────

/** Everyone on the payroll for a cut-off, including people separated during or after it (their last days are paid). */
async function payrollEmployees(periodStart: Date, periodEnd: Date) {
  return db.employee.findMany({
    where: { payProfile: { isNot: null }, dateHired: { lte: periodEnd }, OR: [{ status: { in: [...ACTIVE] } }, { separationDate: { gte: periodStart } }] },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: { id: true, employeeNo: true, firstName: true, lastName: true, user: { select: { id: true } } },
  });
}

/** Create a new DRAFT run for a cut-off; older runs of that period stop being current. */
export async function createRun(code: string, mode: "LEGACY" | "COMPLIANT", actorId: string) {
  const c = cutoffFromCode(code);
  const period = await ensurePeriod(c.year, c.month, c.period);
  if (period.status === "LOCKED" || period.status === "PAID") throw new PayrollError("That cut-off is already paid. Open an adjustment in the next cut-off instead.");
  const emps = await payrollEmployees(period.startDate, period.endDate);
  const attendance = await attendanceFromTimesheets(period.id, emps.map((e) => e.id));
  const run = await db.$transaction(async (tx) => {
    await tx.payrollRun.updateMany({ where: { periodId: period.id, isCurrent: true }, data: { isCurrent: false } });
    const r = await tx.payrollRun.create({ data: { periodId: period.id, mode, attendance: attendance as object, headcount: emps.length } });
    await audit({ actorId, action: "CREATE", entity: "PayrollRun", entityId: r.id, after: { code, mode } }, tx);
    return r;
  }, { timeout: 60_000, maxWait: 10_000 });
  return run;
}

export async function rebuildAttendance(runId: string, actorId: string) {
  const run = await db.payrollRun.findUniqueOrThrow({ where: { id: runId } });
  assertEditable(run.status);
  const p = await db.payrollPeriod.findUniqueOrThrow({ where: { id: run.periodId }, select: { startDate: true, endDate: true } });
  const emps = await payrollEmployees(p.startDate, p.endDate);
  const fresh = await attendanceFromTimesheets(run.periodId, emps.map((e) => e.id));
  const old = (run.attendance ?? {}) as unknown as AttendanceGrid;
  for (const [id, row] of Object.entries(old)) if (row.edited) fresh[id] = { ...row, base: fresh[id]?.base ?? row.base };
  await db.payrollRun.update({ where: { id: runId }, data: { attendance: fresh as object, status: "DRAFT" } });
  await audit({ actorId, action: "UPDATE", entity: "PayrollRun", entityId: runId, after: { attendance: "rebuilt from timesheets" } });
}

function assertEditable(status: string) {
  if (status !== "DRAFT" && status !== "COMPUTED") throw new PayrollError("This run is approved. Send it back to draft first.");
}

export async function updateAttendanceRows(runId: string, patches: Record<string, Partial<AttendanceRow>>, actorId: string) {
  const run = await db.payrollRun.findUniqueOrThrow({ where: { id: runId } });
  assertEditable(run.status);
  const grid = (run.attendance ?? {}) as unknown as AttendanceGrid;
  const changes: Array<{ employeeId: string; before: AttendanceRow; after: AttendanceRow }> = [];
  for (const [employeeId, patch] of Object.entries(patches)) {
    const before = grid[employeeId];
    if (!before) throw new PayrollError("An employee in that change isn't in this run.");
    const after = { ...before, ...patch, edited: true };
    grid[employeeId] = after;
    changes.push({ employeeId, before, after });
  }
  await db.$transaction(async (tx) => {
    await tx.payrollRun.update({ where: { id: runId }, data: { attendance: grid as object, status: "DRAFT" } });
    for (const c of changes) {
      const { base: _b, ...before } = c.before;
      const { base: _a, ...after } = c.after;
      await audit({ actorId, action: "UPDATE", entity: "PayrollRun.attendance", entityId: `${runId}:${c.employeeId}`, before, after }, tx);
    }
  }, { timeout: 60_000, maxWait: 10_000 });
  return changes.length;
}

export const updateAttendanceRow = (runId: string, employeeId: string, patch: Partial<AttendanceRow>, actorId: string) =>
  updateAttendanceRows(runId, { [employeeId]: patch }, actorId);

/** Map the Excel attendance sheet's columns onto the grid, matched by employee number. */
export async function importAttendance(runId: string, rows: Array<Record<string, unknown>>, actorId: string) {
  const run = await db.payrollRun.findUniqueOrThrow({ where: { id: runId } });
  const grid = (run.attendance ?? {}) as unknown as AttendanceGrid;
  const emps = await db.employee.findMany({ where: { id: { in: Object.keys(grid) } }, select: { id: true, employeeNo: true } });
  const byNo = new Map(emps.filter((e) => e.employeeNo).map((e) => [e.employeeNo!, e.id]));
  const norm = (k: string) => k.toLowerCase().replace(/[^a-z]/g, "");
  const COLS: Record<string, keyof AttendanceRow> = {
    totalworkinghours: "hours",
    hours: "hours",
    overtime: "otHours",
    regholidayot: "holidayWorkedHours",
    slvl: "leaveHours",
    regholiday: "holidayHours",
    transpo: "transpo",
    ca: "caNew",
  };
  const patches: Record<string, Partial<AttendanceRow>> = {};
  const unknown: string[] = [];
  for (const r of rows) {
    const entries = Object.entries(r).map(([k, v]) => [norm(k), v] as const);
    const no = String(entries.find(([k]) => k === "employeeno" || k === "empno")?.[1] ?? "").trim();
    if (!no) continue;
    const id = byNo.get(no);
    if (!id) {
      unknown.push(no);
      continue;
    }
    const patch: Partial<AttendanceRow> = {};
    for (const [k, v] of entries) {
      const field = COLS[k];
      if (!field || v === null || v === undefined || v === "") continue;
      const n = Number(String(v).replace(/,/g, ""));
      if (!Number.isFinite(n) || n < 0) throw new PayrollError(`Employee ${no}: "${String(v)}" isn't a number.`);
      (patch as Record<string, number>)[field] = field === "transpo" || field === "caNew" ? Math.round(n * 100) : n;
    }
    patches[id] = patch;
  }
  const n = Object.keys(patches).length ? await updateAttendanceRows(runId, patches, actorId) : 0;
  return { updated: n, unknown };
}

/** Cash-advance balance from the ledger (OPENING/NEW/ADJUSTMENT add, DEDUCTION subtracts). */
export async function loanBalances(employeeIds: string[], upTo?: Date) {
  const entries = await db.loanLedgerEntry.findMany({
    where: { employeeId: { in: employeeIds }, ...(upTo ? { date: { lte: upTo } } : {}) },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  const out = new Map<string, { balance: number; instalment: number }>();
  for (const e of entries) {
    const k = `${e.employeeId}:${e.type}`;
    const cur = out.get(k) ?? { balance: 0, instalment: 0 };
    cur.balance += e.kind === "DEDUCTION" ? -e.amountCentavos : e.amountCentavos;
    if ((e.kind === "OPENING" || e.kind === "NEW") && e.instalmentCentavos) cur.instalment = e.instalmentCentavos;
    out.set(k, cur);
  }
  return out;
}

const applies = (cutoff: "A" | "B" | "BOTH", half: CutoffHalf) => cutoff === "BOTH" || cutoff === half;

/** Compute every payslip of a run. Recomputing replaces the payslips. */
export async function computeRun(runId: string, actorId: string) {
  const run = await db.payrollRun.findUniqueOrThrow({ where: { id: runId }, include: { period: true } });
  assertEditable(run.status);
  const period = run.period;
  const half = period.half as CutoffHalf;
  const endYmd = ymdOf(period.endDate);
  const tables = await rateTablesAt(endYmd);
  const opts = await engineOptions(run.mode);
  const altOpts = await engineOptions(run.mode === "LEGACY" ? "COMPLIANT" : "LEGACY");
  const grid = (run.attendance ?? {}) as unknown as AttendanceGrid;
  const ids = Object.keys(grid);
  const emps = await db.employee.findMany({
    where: { id: { in: ids } },
    include: {
      payProfile: true,
      allowances: { where: { effectiveFrom: { lte: period.endDate }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: period.startDate } }] } },
      recurringDeductions: { where: { isActive: true } },
      adjustments: { where: { OR: [{ runId }, { runId: null, periodCode: period.code }] } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });

  // Cut-off B needs this month's cut-off A
  let aBy = new Map<string, { result: Pick<CutoffResult, "gross" | "basic" | "totalBasic" | "tax" | "taxable" | "carryOut" | "cashAdvanceBalanceAfter">; caDeducted: number; paid: boolean }>();
  if (half === "B") {
    const aCode = `${period.year}-${String(period.month).padStart(2, "0")}-A`;
    const aRun = await db.payrollRun.findFirst({
      where: { period: { code: aCode }, isCurrent: true, status: { in: ["COMPUTED", "APPROVED", "PAID", "LOCKED"] } },
      include: { payslips: { select: { employeeId: true, inputs: true } } },
    });
    if (!aRun) throw new PayrollError(`Compute cut-off A (${aCode}) first: cut-off B needs its gross for SSS and its basic for PhilHealth.`);
    aBy = new Map(
      aRun.payslips.map((p) => {
        const i = p.inputs as { result: never; caDeducted: number } | null;
        return [p.employeeId, { result: i?.result ?? ({} as never), caDeducted: i?.caDeducted ?? 0, paid: aRun.status === "PAID" || aRun.status === "LOCKED" }];
      }),
    );
  }
  const loans = await loanBalances(ids, period.endDate);

  const runWarnings: Array<{ employeeId: string; name: string; message: string }> = [];
  const slips: Array<{ employeeId: string; seq: number; r: CutoffResult; inputs: object }> = [];
  let seq = 0;
  for (const e of emps) {
    const p = e.payProfile;
    const name = `${e.lastName}, ${e.firstName}`;
    if (!p) continue;
    const row = grid[e.id]!;
    const exact = p.hourlyRateExact != null ? Number(p.hourlyRateExact) : p.hourlyRateCentavos != null ? p.hourlyRateCentavos / 100 : null;
    const allowRow = e.allowances.find((a) => a.componentCode === "ALLOWANCE" && applies(a.cutoff, half));
    const loadRow = e.allowances.find((a) => a.componentCode === "LOAD" && applies(a.cutoff, half));
    const semi = p.monthlySalaryCentavos == null ? null : p.paidCutoff === "BOTH" ? Math.round(p.monthlySalaryCentavos / 2) : p.monthlySalaryCentavos;
    const profile: PayProfileInput = {
      payBasis: p.payBasis === "MONTHLY" ? "MONTHLY" : "HOURLY",
      hourlyRate: exact,
      semiMonthlyBasic: semi,
      paidCutoff: p.paidCutoff,
      allowance: allowRow
        ? { mode: allowRow.mode === "PER_HOUR" ? "PER_HOUR" : "FIXED_PER_CUTOFF", amount: allowRow.mode === "FIXED_PER_MONTH" ? Math.round(allowRow.amountCentavos / 2) : allowRow.amountCentavos }
        : { mode: "NONE", amount: 0 },
      load: loadRow?.amountCentavos ?? 0,
      transpo: row.transpo ?? 0,
      otherEarnings: e.adjustments.filter((a) => a.kind === "EARNING").map((a) => ({ code: "ADJ", label: a.label, amount: a.amountCentavos, taxable: a.isTaxable })),
    };
    const rec = (code: string) => e.recurringDeductions.filter((d) => d.componentCode === code && applies(d.cutoff, half)).reduce((s, d) => s + d.amountPerCutoffCentavos, 0);
    const ca = loans.get(`${e.id}:CASH_ADVANCE`);
    const a = aBy.get(e.id);
    let caBalance = ca || row.caNew ? (ca?.balance ?? 0) + (row.caNew ?? 0) : null;
    if (caBalance !== null && half === "B" && a && !a.paid) caBalance -= a.caDeducted;
    const input = {
        half,
        profile,
        attendance: { hours: row.hours, otHours: row.otHours, holidayHours: row.holidayHours, holidayWorkedHours: row.holidayWorkedHours, leaveHours: row.leaveHours, nightHours: row.nightHours ?? 0, rate: row.rate },
        deductions: {
          pagibigFlat: half === "A" ? rec("PAGIBIG") : 0,
          water: rec("WATER"),
          cashAdvance: caBalance !== null && caBalance > 0 ? (ca?.instalment ?? 0) : 0,
          cashAdvanceBalance: caBalance,
          sssLoan: rec("SSS_LOAN"),
          pagibigLoan: rec("PAGIBIG_LOAN"),
          otherDeductions: e.adjustments.filter((x) => x.kind === "DEDUCTION").map((x) => ({ code: "ADJ", label: x.label, amount: x.amountCentavos })),
          typedTax: run.mode === "LEGACY" && half === "A" ? row.typedTax : undefined,
          carryIn: a?.result.carryOut ?? 0,
        },
        cutoffA: half === "B" ? (a?.result ?? { gross: 0, basic: 0, totalBasic: 0, tax: 0, taxable: 0 }) : undefined,
      };
    const r = computeCutoff(input, tables, opts);
    // The other method's net, for the "Legacy vs compliant" column (B uses this method's A figures)
    const alt = computeCutoff(input, tables, altOpts);
    if (half === "B" && !a) r.warnings.push("Not in cut-off A: SSS and PhilHealth use this cut-off only.");
    if (p.rateNote) r.warnings.push(p.rateNote);
    if (!e.tinEnc && r.tax > 0) r.warnings.push("Withholding tax but no TIN on file.");
    if (p.payMethod === "BANK" && !e.bankAccountEnc) r.warnings.push("Paid by bank but no bank account on file.");
    for (const w of r.warnings) runWarnings.push({ employeeId: e.id, name, message: w });
    seq += 1;
    const caDeducted = r.lines.find((l) => l.code === "CASH_ADVANCE")?.amount ?? 0;
    slips.push({
      employeeId: e.id,
      seq,
      r,
      inputs: {
        attendance: row,
        rate: row.rate ?? exact,
        caDeducted,
        altNet: alt.net,
        result: { gross: r.gross, basic: r.basic, totalBasic: r.totalBasic, tax: r.tax, taxable: r.taxable, carryOut: r.carryOut, cashAdvanceBalanceAfter: r.cashAdvanceBalanceAfter },
      },
    });
  }

  const amt = (r: CutoffResult, code: string) => r.lines.filter((l) => l.code === code).reduce((s, l) => s + l.amount, 0);
  const totals = { gross: 0, deductions: 0, net: 0, employer: 0 };
  await db.$transaction(
    async (tx) => {
      await tx.payslip.deleteMany({ where: { runId } });
      for (const s of slips) {
        const r = s.r;
        const employer = r.lines.filter((l) => l.kind === "EMPLOYER").reduce((x, l) => x + l.amount, 0);
        totals.gross += r.gross;
        totals.deductions += r.deductions;
        totals.net += r.net;
        totals.employer += employer;
        await tx.payslip.create({
          data: {
            runId,
            employeeId: s.employeeId,
            seq: s.seq,
            basicCentavos: r.basic,
            allowanceCentavos: r.allowance + r.load + r.transpo,
            overtimeCentavos: r.overtime,
            leavePayCentavos: r.leavePay,
            holidayPayCentavos: r.holiday,
            otherEarningsCentavos: r.otherEarnings,
            grossCentavos: r.gross,
            taxableCentavos: r.taxable,
            sssEeCentavos: r.sss?.ee ?? 0,
            philhealthEeCentavos: r.philhealth?.ee ?? 0,
            pagibigEeCentavos: r.pagibig?.ee ?? 0,
            withholdingTaxCentavos: r.tax,
            loanDeductionsCentavos: amt(r, "CASH_ADVANCE") + amt(r, "SSS_LOAN") + amt(r, "PAGIBIG_LOAN"),
            otherDeductionsCentavos: amt(r, "WATER") + amt(r, "ADJ") + amt(r, "CARRY_IN"),
            totalDeductionsCentavos: r.deductions,
            netCentavos: r.net,
            sssErCentavos: r.sss?.er ?? 0,
            sssEcCentavos: r.sss?.ec ?? 0,
            philhealthErCentavos: r.philhealth?.er ?? 0,
            pagibigErCentavos: r.pagibig?.er ?? 0,
            carryOverCentavos: r.carryOut,
            lines: r.lines as unknown as object[],
            inputs: s.inputs,
            warnings: r.warnings,
            payslipLines: {
              create: r.lines.map((l, i) => ({ code: l.code, label: l.label, kind: l.kind, amountCentavos: l.amount, note: l.note ?? null, sortOrder: i })),
            },
          },
        });
      }
      await tx.payrollRun.update({
        where: { id: runId },
        data: {
          status: "COMPUTED",
          computedAt: new Date(),
          computedById: actorId,
          grossCentavos: totals.gross,
          deductionsCentavos: totals.deductions,
          netCentavos: totals.net,
          employerCentavos: totals.employer,
          headcount: slips.length,
          warnings: runWarnings as object[],
        },
      });
      await tx.payrollPeriod.update({ where: { id: period.id }, data: { status: "COMPUTED" } });
      await audit({ actorId, action: "UPDATE", entity: "PayrollRun", entityId: runId, after: { status: "COMPUTED", ...totals, headcount: slips.length } }, tx);
    },
    { timeout: 60_000 },
  );
  return { ...totals, headcount: slips.length, warnings: runWarnings.length };
}

export async function approveRun(runId: string, actorId: string) {
  const run = await db.payrollRun.findUniqueOrThrow({ where: { id: runId } });
  if (run.status !== "COMPUTED") throw new PayrollError("Compute the run before approving it.");
  if (run.computedById === actorId && (await setting("payroll.requireSecondApprover", false))) {
    throw new PayrollError("Another approver must approve a run you computed.");
  }
  await db.$transaction(async (tx) => {
    await tx.payrollRun.update({ where: { id: runId }, data: { status: "APPROVED", approvedAt: new Date(), approvedById: actorId } });
    // Stage 8: accrue the payroll in the ledger
    await postPayrollApproval(runId, actorId, tx);
    await tx.payrollPeriod.update({ where: { id: run.periodId }, data: { status: "APPROVED" } });
    await audit({ actorId, action: "APPROVE", entity: "PayrollRun", entityId: runId, before: { status: run.status }, after: { status: "APPROVED" } }, tx);
  }, { timeout: 60_000, maxWait: 10_000 });
  await (await import("@/modules/automations/engine")).fireAndForget("payroll.approved", runId);
}

export async function reopenRun(runId: string, actorId: string) {
  const run = await db.payrollRun.findUniqueOrThrow({ where: { id: runId } });
  if (run.status !== "APPROVED") throw new PayrollError("Only an approved, unpaid run can go back to draft.");
  await db.$transaction(async (tx) => {
    await tx.payrollRun.update({ where: { id: runId }, data: { status: "COMPUTED", approvedAt: null, approvedById: null } });
    await reverseSource("PAYROLL", runId, "payroll sent back for changes", actorId, tx);
    await tx.payrollPeriod.update({ where: { id: run.periodId }, data: { status: "COMPUTED" } });
    await audit({ actorId, action: "UPDATE", entity: "PayrollRun", entityId: runId, before: { status: "APPROVED" }, after: { status: "COMPUTED" } }, tx);
  }, { timeout: 60_000, maxWait: 10_000 });
}

/** Mark paid: post loan deductions to the ledger, release payslips, tell employees. */
export async function markPaid(runId: string, actorId: string, actualPayDate?: Ymd) {
  const run = await db.payrollRun.findUniqueOrThrow({
    where: { id: runId },
    include: { period: true, payslips: { include: { employee: { select: { user: { select: { id: true } } } } } } },
  });
  if (run.status !== "APPROVED") throw new PayrollError("Approve the run before marking it paid.");
  const payDate = actualPayDate ?? ymdOf(run.period.payDate);
  await db.$transaction(
    async (tx) => {
      for (const p of run.payslips) {
        const lines = p.lines as unknown as Array<{ code: string; amount: number }>;
        const caNew = (p.inputs as { attendance?: { caNew?: number } } | null)?.attendance?.caNew ?? 0;
        if (caNew > 0) {
          await tx.loanLedgerEntry.create({
            data: { employeeId: p.employeeId, type: "CASH_ADVANCE", kind: "NEW", date: run.period.startDate, amountCentavos: caNew, note: `Released, payroll ${run.period.code}`, createdById: actorId },
          });
        }
        for (const [code, type] of [
          ["CASH_ADVANCE", "CASH_ADVANCE"],
          ["SSS_LOAN", "SSS_LOAN"],
          ["PAGIBIG_LOAN", "PAGIBIG_LOAN"],
        ] as const) {
          const amount = lines.filter((l) => l.code === code).reduce((s, l) => s + l.amount, 0);
          if (amount <= 0) continue;
          await tx.loanLedgerEntry.create({
            data: { employeeId: p.employeeId, type, kind: "DEDUCTION", date: date(payDate), amountCentavos: amount, payslipId: p.id, note: `Payroll ${run.period.code}`, createdById: actorId },
          });
        }
      }
      await tx.payslip.updateMany({ where: { runId }, data: { releasedAt: new Date() } });
      await postPayrollPayment(runId, payDate, actorId, tx);
      await tx.payrollRun.update({ where: { id: runId }, data: { status: "PAID", paidAt: new Date(), actualPayDate: date(payDate) } });
      await tx.payrollPeriod.update({ where: { id: run.periodId }, data: { status: "PAID" } });
      await audit({ actorId, action: "UPDATE", entity: "PayrollRun", entityId: runId, before: { status: "APPROVED" }, after: { status: "PAID", payDate } }, tx);
    },
    { timeout: 60_000 },
  );
  const users = run.payslips.map((p) => p.employee.user?.id).filter((x): x is string => Boolean(x));
  await notify(users, { title: `Your payslip for ${run.period.code} is ready`, body: "Open Payslips to view or download it.", href: "/me/payslips", kind: "PAYROLL" }).catch(() => 0);
}

export async function lockRun(runId: string, actorId: string) {
  const run = await db.payrollRun.findUniqueOrThrow({ where: { id: runId }, include: { period: true } });
  if (run.status !== "PAID") throw new PayrollError("Only a paid run can be locked.");
  await db.$transaction(async (tx) => {
    await tx.payrollRun.update({ where: { id: runId }, data: { status: "LOCKED", lockedAt: new Date() } });
    await tx.payrollPeriod.update({ where: { id: run.periodId }, data: { status: "LOCKED" } });
    await tx.timesheet.updateMany({
      where: { date: { gte: run.period.startDate, lte: run.period.endDate } },
      data: { lockedAt: new Date() },
    });
    await audit({ actorId, action: "UPDATE", entity: "PayrollRun", entityId: runId, before: { status: "PAID" }, after: { status: "LOCKED" } }, tx);
  }, { timeout: 60_000, maxWait: 10_000 });
}

// ── Loans ───────────────────────────────────────────────────────────────────

export async function addLoanEntry(
  input: { employeeId: string; type: "CASH_ADVANCE" | "SSS_LOAN" | "PAGIBIG_LOAN" | "COMPANY_LOAN"; kind: "NEW" | "ADJUSTMENT"; amount: number; instalment?: number | null; date: Ymd; note?: string },
  actorId: string,
) {
  const row = await db.loanLedgerEntry.create({
    data: {
      employeeId: input.employeeId,
      type: input.type,
      kind: input.kind,
      date: date(input.date),
      amountCentavos: input.amount,
      instalmentCentavos: input.instalment ?? null,
      note: input.note ?? null,
      createdById: actorId,
    },
  });
  await audit({ actorId, action: "CREATE", entity: "LoanLedgerEntry", entityId: row.id, after: row });
  return row;
}

export async function addAdjustment(
  input: { employeeId: string; periodCode: string; kind: "EARNING" | "DEDUCTION"; label: string; amount: number; isTaxable: boolean; reason: string },
  actorId: string,
) {
  cutoffFromCode(input.periodCode);
  const { amount, ...rest } = input;
  const row = await db.adjustment.create({ data: { ...rest, amountCentavos: amount, createdById: actorId } });
  await audit({ actorId, action: "CREATE", entity: "Adjustment", entityId: row.id, after: row });
  return row;
}

// ── 13th month ──────────────────────────────────────────────────────────────

/**
 * PD 851: 1/12 of basic salary earned (basic + paid leave + holiday pay). The window is
 * CPPMI's December–November by default (setting payroll.thirteenthWindow), or the calendar year.
 */
export async function thirteenthWindow(year: number): Promise<{ start: Ymd; end: Ymd; kind: string }> {
  const kind = await setting<string>("payroll.thirteenthWindow", "DEC_NOV");
  return kind === "CALENDAR" ? { start: `${year}-01-01`, end: `${year}-12-31`, kind } : { start: `${year - 1}-12-01`, end: `${year}-11-30`, kind };
}

export async function computeThirteenth(year: number, actorId: string) {
  const w = await thirteenthWindow(year);
  const slips = await db.payslip.findMany({
    where: { run: { isCurrent: true, status: { in: ["APPROVED", "PAID", "LOCKED"] }, period: { payDate: { gte: date(w.start), lte: date(w.end) } } } },
    include: { employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true } } },
  });
  const by = new Map<string, { employeeId: string; employeeNo: string | null; name: string; basic: number; cutoffs: number }>();
  for (const s of slips) {
    const cur = by.get(s.employeeId) ?? { employeeId: s.employeeId, employeeNo: s.employee.employeeNo, name: `${s.employee.lastName}, ${s.employee.firstName}`, basic: 0, cutoffs: 0 };
    cur.basic += s.basicCentavos + s.leavePayCentavos + s.holidayPayCentavos;
    cur.cutoffs += 1;
    by.set(s.employeeId, cur);
  }
  const rows = [...by.values()].sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ ...r, amount: Math.round(r.basic / 12) }));
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const run = await db.thirteenthMonthRun.create({
    data: { year, windowStart: date(w.start), windowEnd: date(w.end), rows: rows as object[], totalCentavos: total, computedById: actorId, status: "COMPUTED" },
  });
  await audit({ actorId, action: "CREATE", entity: "ThirteenthMonthRun", entityId: run.id, after: { year, total, employees: rows.length } });
  return run;
}

// ── Monthly government report ───────────────────────────────────────────────

/** SSS / PhilHealth / Pag-IBIG / tax per employee for a month (both cut-offs, current runs). */
export async function monthlyRemittance(year: number, month: number) {
  const slips = await db.payslip.findMany({
    where: { run: { isCurrent: true, status: { in: ["COMPUTED", "APPROVED", "PAID", "LOCKED"] }, period: { year, month } } },
    include: { employee: { select: { employeeNo: true, firstName: true, lastName: true } }, run: { select: { period: { select: { half: true } } } } },
  });
  const by = new Map<string, { employeeNo: string | null; name: string; gross: number; sssEe: number; sssEr: number; sssEc: number; phEe: number; phEr: number; hdmfEe: number; hdmfEr: number; tax: number }>();
  for (const s of slips) {
    const r = by.get(s.employeeId) ?? { employeeNo: s.employee.employeeNo, name: `${s.employee.lastName}, ${s.employee.firstName}`, gross: 0, sssEe: 0, sssEr: 0, sssEc: 0, phEe: 0, phEr: 0, hdmfEe: 0, hdmfEr: 0, tax: 0 };
    r.gross += s.grossCentavos;
    r.sssEe += s.sssEeCentavos;
    r.sssEr += s.sssErCentavos;
    r.sssEc += s.sssEcCentavos;
    r.phEe += s.philhealthEeCentavos;
    r.phEr += s.philhealthErCentavos;
    r.hdmfEe += s.pagibigEeCentavos;
    r.hdmfEr += s.pagibigErCentavos;
    r.tax += s.withholdingTaxCentavos;
    by.set(s.employeeId, r);
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function currentCode(today: Ymd = toManilaYmd()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today)!;
  const day = Number(m[3]);
  const half = day >= 26 || day <= 10 ? "A" : "B";
  if (day >= 26) {
    const next = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
    return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-A`;
  }
  return `${m[1]}-${m[2]}-${half}`;
}

/** Keep payroll periods open for the next 12 months (both cut-offs). */
export async function ensurePeriodsAhead(months = 12, from: Ymd = toManilaYmd()) {
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const existing = new Set((await db.payrollPeriod.findMany({ select: { code: true } })).map((p) => p.code));
  for (let i = 0; i <= months; i++) {
    for (const h of ["A", "B"] as const) {
      const code = `${y}-${String(m).padStart(2, "0")}-${h}`;
      if (!existing.has(code)) await ensurePeriod(y, m, h);
    }
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }
}

/** The workbook's Monthly Payroll Report: both cut-offs of a month per employee, same column order. */
export async function monthlyPayrollReport(year: number, month: number) {
  const slips = await db.payslip.findMany({
    where: { run: { isCurrent: true, status: { in: ["COMPUTED", "APPROVED", "PAID", "LOCKED"] }, period: { year, month } } },
    include: { employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true } } },
  });
  const loans = await loanBalances([...new Set(slips.map((s) => s.employeeId))]);
  type Row = { employeeNo: string | null; name: string; basic: number; sil: number; holiday: number; allowance: number; overtime: number; gross: number; sss: number; philhealth: number; pagibig: number; sssLoan: number; pagibigLoan: number; others: number; net: number; loanBalance: number };
  const by = new Map<string, Row>();
  const line = (s: (typeof slips)[number], code: string) => (s.lines as unknown as Array<{ code: string; amount: number }>).filter((l) => l.code === code).reduce((x, l) => x + l.amount, 0);
  for (const s of slips) {
    const r = by.get(s.employeeId) ?? { employeeNo: s.employee.employeeNo, name: `${s.employee.lastName}, ${s.employee.firstName}`, basic: 0, sil: 0, holiday: 0, allowance: 0, overtime: 0, gross: 0, sss: 0, philhealth: 0, pagibig: 0, sssLoan: 0, pagibigLoan: 0, others: 0, net: 0, loanBalance: 0 };
    r.basic += s.basicCentavos;
    r.sil += s.leavePayCentavos;
    r.holiday += s.holidayPayCentavos;
    r.allowance += s.allowanceCentavos;
    r.overtime += s.overtimeCentavos;
    r.gross += s.grossCentavos;
    r.sss += s.sssEeCentavos;
    r.philhealth += s.philhealthEeCentavos;
    r.pagibig += s.pagibigEeCentavos;
    r.sssLoan += line(s, "SSS_LOAN");
    r.pagibigLoan += line(s, "PAGIBIG_LOAN");
    r.others += line(s, "WATER") + line(s, "CASH_ADVANCE") + line(s, "ADJ") + line(s, "CARRY_IN") + s.withholdingTaxCentavos;
    r.net += s.netCentavos;
    r.loanBalance = ["CASH_ADVANCE", "SSS_LOAN", "PAGIBIG_LOAN", "COMPANY_LOAN"].reduce((x, t) => x + Math.max(0, loans.get(`${s.employeeId}:${t}`)?.balance ?? 0), 0);
    by.set(s.employeeId, r);
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** 13th-month preview like the "13th" sheet: basic per month in the window, total, ÷ 12. */
export async function thirteenthPreview(year: number) {
  const w = await thirteenthWindow(year);
  const slips = await db.payslip.findMany({
    where: { run: { isCurrent: true, status: { in: ["COMPUTED", "APPROVED", "PAID", "LOCKED"] }, period: { payDate: { gte: date(w.start), lte: date(w.end) } } } },
    include: { employee: { select: { firstName: true, lastName: true } }, run: { select: { period: { select: { year: true, month: true } } } } },
  });
  const months: string[] = [];
  for (let d = w.start.slice(0, 7); d <= w.end.slice(0, 7); ) {
    months.push(d);
    const [yy, mm] = d.split("-").map(Number) as [number, number];
    d = mm === 12 ? `${yy + 1}-01` : `${yy}-${String(mm + 1).padStart(2, "0")}`;
  }
  const by = new Map<string, { name: string; perMonth: Record<string, number>; total: number }>();
  for (const s of slips) {
    const key = `${s.run.period.year}-${String(s.run.period.month).padStart(2, "0")}`;
    const r = by.get(s.employeeId) ?? { name: `${s.employee.lastName}, ${s.employee.firstName}`, perMonth: {}, total: 0 };
    const v = s.basicCentavos + s.leavePayCentavos + s.holidayPayCentavos;
    r.perMonth[key] = (r.perMonth[key] ?? 0) + v;
    r.total += v;
    by.set(s.employeeId, r);
  }
  return { window: w, months, rows: [...by.values()].sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ ...r, thirteenth: Math.round(r.total / 12) })) };
}

export { compareYmd };
