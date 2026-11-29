import "server-only";

import { db } from "@/lib/db";
import { cutoffFromCode, formatManila } from "@/lib/dates";

import type { PayslipView } from "./payslip-pdf";
import type { Prisma } from "@/generated/prisma/client";

import { loanBalances, type AttendanceGrid } from "./service";

export function periodLabel(code: string): string {
  const c = cutoffFromCode(code);
  return `${c.period} · ${formatManila(c.start, "MMM d")} – ${formatManila(c.end, "MMM d, yyyy")}`;
}

export async function listPeriods(limit = 24) {
  return db.payrollPeriod.findMany({
    orderBy: [{ year: "desc" }, { month: "desc" }, { half: "desc" }],
    take: limit,
    include: { runs: { where: { isCurrent: true }, select: { id: true, status: true, mode: true, netCentavos: true, headcount: true } } },
  });
}

export async function getRun(runId: string) {
  const run = await db.payrollRun.findUnique({
    where: { id: runId },
    include: {
      period: true,
      payslips: {
        orderBy: { seq: "asc" },
        include: { employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true, payProfile: { select: { payBasis: true } }, department: { select: { name: true } } } } },
      },
      adjustments: { include: { employee: { select: { firstName: true, lastName: true } } }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!run) return null;
  const grid = (run.attendance ?? {}) as unknown as AttendanceGrid;
  const ids = Object.keys(grid);
  const people = await db.employee.findMany({
    where: { id: { in: ids } },
    select: { id: true, employeeNo: true, firstName: true, lastName: true, payProfile: { select: { payBasis: true, hourlyRateExact: true, hourlyRateCentavos: true } } },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  // Previous cut-off's net per employee, for the variance column
  const prev = await db.payrollRun.findFirst({
    where: { isCurrent: true, status: { not: "DRAFT" }, period: { payDate: { lt: run.period.payDate } } },
    orderBy: { period: { payDate: "desc" } },
    include: { period: { select: { code: true } }, payslips: { select: { employeeId: true, netCentavos: true } } },
  });
  const previousNet = new Map(prev?.payslips.map((p) => [p.employeeId, p.netCentavos]) ?? []);
  const users = [run.computedById, run.approvedById].filter((x): x is string => Boolean(x));
  const names = new Map((await db.user.findMany({ where: { id: { in: users } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return { run, grid, people, previousNet, previousCode: prev?.period.code ?? null, computedBy: run.computedById ? names.get(run.computedById) : null, approvedBy: run.approvedById ? names.get(run.approvedById) : null };
}

type SlipWithJoins = Awaited<ReturnType<typeof payslipsForPdf>>[number];

export async function payslipsForPdf(where: Prisma.PayslipWhereInput) {
  return db.payslip.findMany({
    where,
    orderBy: { seq: "asc" },
    include: {
      run: { select: { mode: true, status: true, period: { select: { code: true, payDate: true, startDate: true, endDate: true, half: true, year: true } } } },
      employee: {
        select: {
          id: true,
          employeeNo: true,
          firstName: true,
          lastName: true,
          middleName: true,
          department: { select: { name: true } },
          position: { select: { title: true } },
          payProfile: { select: { payMethod: true } },
        },
      },
    },
  });
}

/** Payslip views with YTD totals, SIL balance and open loan balances (batched queries). */
export async function toViews(slips: SlipWithJoins[]): Promise<PayslipView[]> {
  if (!slips.length) return [];
  const ids = [...new Set(slips.map((s) => s.employeeId))];
  const year = slips[0]!.run.period.year;
  const [ytdSlips, sil, loans] = await Promise.all([
    db.payslip.findMany({
      where: { employeeId: { in: ids }, run: { isCurrent: true, status: { in: ["APPROVED", "PAID", "LOCKED", "COMPUTED"] }, period: { year } } },
      select: { employeeId: true, grossCentavos: true, withholdingTaxCentavos: true, netCentavos: true, run: { select: { period: { select: { payDate: true } } } } },
    }),
    db.leaveBalance.findMany({ where: { employeeId: { in: ids }, year, leaveType: { code: "SIL" } } }),
    loanBalances(ids),
  ]);
  return slips.map((p) => {
    const lines = p.lines as unknown as PayslipView["lines"];
    const inputs = (p.inputs ?? {}) as { result?: { cashAdvanceBalanceAfter?: number | null } };
    const upTo = p.run.period.payDate;
    const ytd = ytdSlips
      .filter((x) => x.employeeId === p.employeeId && x.run.period.payDate <= upTo)
      .reduce((a, x) => ({ gross: a.gross + x.grossCentavos, tax: a.tax + x.withholdingTaxCentavos, net: a.net + x.netCentavos }), { gross: 0, tax: 0, net: 0 });
    const b = sil.find((x) => x.employeeId === p.employeeId);
    const loanBalancesList = (
      [
        ["SSS_LOAN", "SSS loan"],
        ["PAGIBIG_LOAN", "Pag-IBIG loan"],
        ["COMPANY_LOAN", "Company loan"],
      ] as const
    )
      .map(([t, label]) => ({ label, balance: loans.get(`${p.employeeId}:${t}`)?.balance ?? 0 }))
      .filter((x) => x.balance > 0);
    return {
      periodCode: p.run.period.code,
      periodLabel: periodLabel(p.run.period.code),
      periodStart: p.run.period.startDate,
      periodEnd: p.run.period.endDate,
      half: p.run.period.half,
      payDate: p.run.period.payDate,
      seq: p.seq,
      employeeNo: p.employee.employeeNo,
      lastName: p.employee.lastName,
      firstName: p.employee.firstName,
      name: `${p.employee.lastName.toUpperCase()}, ${p.employee.firstName}${p.employee.middleName ? ` ${p.employee.middleName[0]}.` : ""}`,
      position: p.employee.position?.title ?? null,
      department: p.employee.department?.name ?? null,
      payMethod: p.employee.payProfile?.payMethod ?? "CASH",
      mode: p.run.mode,
      lines,
      gross: p.grossCentavos,
      deductions: p.totalDeductionsCentavos,
      net: p.netCentavos,
      cashAdvanceBalance: inputs.result?.cashAdvanceBalanceAfter ?? null,
      loanBalances: loanBalancesList,
      silBalance: b ? Number(b.entitled) + Number(b.carriedOver ?? 0) - Number(b.used) - Number(b.pending ?? 0) : null,
      ytd,
      draft: p.run.status === "DRAFT" || p.run.status === "COMPUTED",
    };
  });
}

/** The employee's own released payslips. */
export async function myPayslips(employeeId: string) {
  return db.payslip.findMany({
    where: { employeeId, releasedAt: { not: null }, run: { isCurrent: true } },
    orderBy: { run: { period: { payDate: "desc" } } },
    include: { run: { select: { period: { select: { code: true, payDate: true } } } } },
  });
}
