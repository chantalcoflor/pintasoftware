import "server-only";

import { db } from "@/lib/db";

import { annualTotals } from "./annual";

/** Released, current payslips paid within a calendar year, and the 13th month paid that year. */
export async function yearTotals(employeeId: string, year: number) {
  const from = new Date(`${year}-01-01T00:00:00Z`);
  const to = new Date(`${year + 1}-01-01T00:00:00Z`);
  const [slips, runs] = await Promise.all([
    db.payslip.findMany({
      where: { employeeId, releasedAt: { not: null }, run: { isCurrent: true, period: { payDate: { gte: from, lt: to } } } },
      select: { grossCentavos: true, nonTaxableCentavos: true, taxableCentavos: true, sssEeCentavos: true, philhealthEeCentavos: true, pagibigEeCentavos: true, withholdingTaxCentavos: true, netCentavos: true },
    }),
    db.thirteenthMonthRun.findMany({ where: { year, status: { in: ["PAID", "LOCKED"] } }, select: { rows: true } }),
  ]);
  const thirteenth = runs
    .flatMap((r) => (Array.isArray(r.rows) ? (r.rows as Array<{ employeeId?: string; thirteenth?: number }>) : []))
    .filter((r) => r.employeeId === employeeId)
    .reduce((a, r) => a + (r.thirteenth ?? 0), 0);
  return annualTotals(slips, thirteenth);
}
