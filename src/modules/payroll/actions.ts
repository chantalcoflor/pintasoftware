"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { isYmd } from "@/lib/dates";
import { pesosToCentavos } from "@/lib/money";

import {
  PayrollError,
  addAdjustment,
  addLoanEntry,
  approveRun,
  computeRun,
  computeThirteenth,
  createRun,
  lockRun,
  markPaid,
  importAttendance,
  rebuildAttendance,
  reopenRun,
  updateAttendanceRows,
  type AttendanceRow,
} from "./service";
import { OPEN_QUESTIONS_KEY, PAYROLL_OPEN_QUESTIONS } from "./open-questions";

export interface ActionResult {
  ok: boolean;
  message?: string;
  error?: string;
  id?: string;
}

const id = z.string().min(1).max(40);
const code = z.string().regex(/^\d{4}-\d{2}-(A|B)$/, "Pick a cut-off.");
const money = z.coerce.number().min(0).max(10_000_000);

async function wrap(fn: () => Promise<ActionResult>, fallback: string): Promise<ActionResult> {
  try {
    const r = await fn();
    revalidatePath("/admin/payroll", "layout");
    return r;
  } catch (e) {
    if (e instanceof PayrollError || e instanceof AuthError || e instanceof z.ZodError) {
      return { ok: false, error: e instanceof z.ZodError ? (e.issues[0]?.message ?? fallback) : e.message };
    }
    console.error(e);
    return { ok: false, error: fallback };
  }
}

export async function createRunAction(periodCode: string, mode: string): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.run");
  return wrap(async () => {
    const run = await createRun(code.parse(periodCode), z.enum(["LEGACY", "COMPLIANT"]).parse(mode), user.id);
    return { ok: true, message: "Run created from the timesheets.", id: run.id };
  }, "Couldn't create the run.");
}

export async function rebuildAttendanceAction(runId: string): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.run");
  return wrap(async () => {
    await rebuildAttendance(id.parse(runId), user.id);
    return { ok: true, message: "Attendance rebuilt from timesheets (your edits were kept)." };
  }, "Couldn't rebuild the attendance.");
}

const num = (max: number) => z.union([z.literal(""), z.coerce.number().min(0).max(max)]).transform((v) => (v === "" ? 0 : v));
const rowSchema = z.object({
  hours: num(400),
  otHours: num(200),
  holidayHours: num(200),
  holidayWorkedHours: num(200),
  leaveHours: num(200),
  nightHours: num(200).optional(),
  transpo: num(1_000_000),
  caNew: num(10_000_000).optional(),
  typedTax: num(10_000_000).optional(),
  rate: z.union([z.literal(""), z.coerce.number().positive().max(100_000)]).optional(),
});

function toPatch(v: z.infer<typeof rowSchema>): Partial<AttendanceRow> {
  return {
    hours: v.hours,
    otHours: v.otHours,
    holidayHours: v.holidayHours,
    holidayWorkedHours: v.holidayWorkedHours,
    leaveHours: v.leaveHours,
    nightHours: v.nightHours ?? 0,
    transpo: pesosToCentavos(v.transpo),
    caNew: pesosToCentavos(v.caNew ?? 0),
    typedTax: pesosToCentavos(v.typedTax ?? 0),
    rate: v.rate === "" || v.rate === undefined ? null : v.rate,
  };
}

export async function saveAttendanceRowAction(runId: string, employeeId: string, values: Record<string, unknown>): Promise<ActionResult> {
  return saveAttendanceGridAction(runId, { [employeeId]: values });
}

/** Save every edited row of the grid in one go (each change audited). */
export async function saveAttendanceGridAction(runId: string, rows: Record<string, Record<string, unknown>>): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.run");
  return wrap(async () => {
    const patches: Record<string, Partial<AttendanceRow>> = {};
    for (const [employeeId, values] of Object.entries(rows).slice(0, 500)) {
      const parsed = rowSchema.safeParse(values);
      if (!parsed.success) throw new PayrollError(`Check the numbers in the highlighted row: ${parsed.error.issues[0]?.message ?? "invalid value"}.`);
      patches[id.parse(employeeId)] = toPatch(parsed.data);
    }
    const n = await updateAttendanceRows(id.parse(runId), patches, user.id);
    return { ok: true, message: `Saved ${n} row(s). Compute again to update the payslips.` };
  }, "Couldn't save the attendance.");
}

export async function importAttendanceAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.run");
  return wrap(async () => {
    const runId = id.parse(fd.get("runId"));
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) throw new PayrollError("Choose an .xlsx file.");
    if (file.size > 5 * 1024 * 1024) throw new PayrollError("The file is larger than 5 MB.");
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) throw new PayrollError("The workbook has no sheets.");
    // Header row: the first row that has an "Employee no." cell
    let headerRow = 0;
    ws.eachRow((row, n) => {
      if (!headerRow && row.values && (row.values as unknown[]).some((v) => /employee\s*no|emp\s*no/i.test(String(v ?? "")))) headerRow = n;
    });
    if (!headerRow) throw new PayrollError('No "Employee no." column found.');
    const headers = (ws.getRow(headerRow).values as unknown[]).map((v) => String(v ?? "").trim());
    const rows: Array<Record<string, unknown>> = [];
    ws.eachRow((row, n) => {
      if (n <= headerRow) return;
      const vals = row.values as unknown[];
      const rec: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        if (!h) return;
        const v = vals[i];
        rec[h] = v && typeof v === "object" && "result" in (v as object) ? (v as { result: unknown }).result : v;
      });
      rows.push(rec);
    });
    const r = await importAttendance(runId, rows, user.id);
    return { ok: true, message: `Imported ${r.updated} row(s).${r.unknown.length ? ` Not in this run: ${r.unknown.slice(0, 5).join(", ")}${r.unknown.length > 5 ? "…" : ""}.` : ""}` };
  }, "Couldn't import the file.");
}

export async function computeRunAction(runId: string): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.run");
  return wrap(async () => {
    const r = await computeRun(id.parse(runId), user.id);
    return { ok: true, message: `Computed ${r.headcount} payslip(s)${r.warnings ? `, ${r.warnings} warning(s) to review` : ""}.` };
  }, "Couldn't compute the run.");
}

export async function approveRunAction(runId: string): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.approve");
  return wrap(async () => {
    await approveRun(id.parse(runId), user.id);
    return { ok: true, message: "Run approved." };
  }, "Couldn't approve the run.");
}

export async function reopenRunAction(runId: string): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.approve");
  return wrap(async () => {
    await reopenRun(id.parse(runId), user.id);
    return { ok: true, message: "Run sent back for changes." };
  }, "Couldn't reopen the run.");
}

export async function markPaidAction(runId: string, payDate?: string): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.approve");
  return wrap(async () => {
    await markPaid(id.parse(runId), user.id, payDate && isYmd(payDate) ? payDate : undefined);
    return { ok: true, message: "Marked paid. Payslips are now visible to employees." };
  }, "Couldn't mark the run paid.");
}

export async function lockRunAction(runId: string): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.approve");
  return wrap(async () => {
    await lockRun(id.parse(runId), user.id);
    return { ok: true, message: "Run locked. Its timesheets can no longer change." };
  }, "Couldn't lock the run.");
}

const loanSchema = z.object({
  employeeId: id,
  type: z.enum(["CASH_ADVANCE", "SSS_LOAN", "PAGIBIG_LOAN", "COMPANY_LOAN"]),
  kind: z.enum(["NEW", "ADJUSTMENT"]),
  amount: z.coerce.number().refine((n) => n !== 0 && Math.abs(n) <= 10_000_000, "Enter an amount."),
  instalment: z.union([z.literal(""), money]).optional(),
  date: z.string().refine(isYmd, "Pick a date."),
  note: z.string().trim().max(300).optional(),
});

export async function addLoanEntryAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.run");
  return wrap(async () => {
    const v = loanSchema.parse(Object.fromEntries(fd));
    if (v.kind === "NEW" && v.amount < 0) throw new PayrollError("A new loan must be a positive amount.");
    await addLoanEntry(
      {
        employeeId: v.employeeId,
        type: v.type,
        kind: v.kind,
        amount: v.amount < 0 ? -pesosToCentavos(-v.amount) : pesosToCentavos(v.amount),
        instalment: v.instalment === "" || v.instalment === undefined ? null : pesosToCentavos(v.instalment),
        date: v.date,
        note: v.note,
      },
      user.id,
    );
    return { ok: true, message: "Ledger entry added." };
  }, "Couldn't add the entry.");
}

const adjSchema = z.object({
  employeeId: id,
  periodCode: code,
  kind: z.enum(["EARNING", "DEDUCTION"]),
  label: z.string().trim().min(2, "Name the adjustment.").max(80),
  amount: z.coerce.number().positive("Enter an amount.").max(10_000_000),
  isTaxable: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
  reason: z.string().trim().min(3, "Give a reason.").max(300),
});

export async function addAdjustmentAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.run");
  return wrap(async () => {
    const v = adjSchema.parse(Object.fromEntries(fd));
    await addAdjustment({ ...v, amount: pesosToCentavos(v.amount) }, user.id);
    return { ok: true, message: "Adjustment added. Compute the run to apply it." };
  }, "Couldn't add the adjustment.");
}

export async function deleteAdjustmentAction(adjustmentId: string): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.run");
  return wrap(async () => {
    const before = await db.adjustment.findUniqueOrThrow({ where: { id: id.parse(adjustmentId) }, include: { run: { select: { status: true } } } });
    if (before.run && !["DRAFT", "COMPUTED"].includes(before.run.status)) throw new PayrollError("That run is approved; the adjustment can't be removed.");
    await db.adjustment.delete({ where: { id: before.id } });
    await audit({ actorId: user.id, action: "DELETE", entity: "Adjustment", entityId: before.id, before });
    return { ok: true, message: "Adjustment removed." };
  }, "Couldn't remove the adjustment.");
}

export async function computeThirteenthAction(year: number): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.run");
  return wrap(async () => {
    const r = await computeThirteenth(z.number().int().min(2020).max(2100).parse(year), user.id);
    return { ok: true, message: "13th-month pay computed.", id: r.id };
  }, "Couldn't compute the 13th month.");
}

const settingKeys = z.enum(["payroll.engineMode", "payroll.withholdingMethod", "payroll.requireSecondApprover", "payroll.legacyPhilhealthBps", "payroll.thirteenthWindow"]);

export async function saveSettingAction(key: string, value: string): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.approve");
  return wrap(async () => {
    const k = settingKeys.parse(key);
    const parsed: unknown =
      k === "payroll.requireSecondApprover"
        ? value === "true"
        : k === "payroll.legacyPhilhealthBps"
          ? z.coerce.number().int().min(0).max(2000).parse(value)
          : k === "payroll.thirteenthWindow"
            ? z.enum(["DEC_NOV", "CALENDAR"]).parse(value)
          : k === "payroll.engineMode"
            ? z.enum(["LEGACY", "COMPLIANT"]).parse(value)
            : z.enum(["PER_CUTOFF", "MONTHLY_IN_B"]).parse(value);
    const before = await db.setting.findUnique({ where: { key: k } });
    await db.setting.upsert({ where: { key: k }, create: { key: k, value: parsed as never }, update: { value: parsed as never } });
    await audit({ actorId: user.id, action: "UPDATE", entity: "Setting", entityId: k, before: before?.value, after: parsed });
    return { ok: true, message: "Setting saved." };
  }, "Couldn't save the setting.");
}

export async function resolveOpenQuestionAction(questionId: string, resolved: boolean): Promise<ActionResult> {
  const { user } = await requirePermission("payroll.approve");
  return wrap(async () => {
    const q = PAYROLL_OPEN_QUESTIONS.find((x) => x.id === questionId);
    if (!q) throw new PayrollError("Unknown question.");
    const row = await db.setting.findUnique({ where: { key: OPEN_QUESTIONS_KEY } });
    const before = (row?.value as string[] | undefined) ?? [];
    const after = resolved ? [...new Set([...before, q.id])] : before.filter((x) => x !== q.id);
    await db.setting.upsert({ where: { key: OPEN_QUESTIONS_KEY }, create: { key: OPEN_QUESTIONS_KEY, value: after }, update: { value: after } });
    await audit({ actorId: user.id, action: "UPDATE", entity: "Setting", entityId: OPEN_QUESTIONS_KEY, before, after });
    revalidatePath("/admin");
    return { ok: true, message: resolved ? "Marked as decided." : "Reopened." };
  }, "Couldn't save.");
}
