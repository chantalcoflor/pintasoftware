import "server-only";

import { db } from "@/lib/db";
import { sqmOf } from "@/modules/reports/aggregate";

/** KPI actuals Pinta can measure for one employee over a calendar year. */
export async function kpiHints(employeeId: string, year: number): Promise<Record<string, number | null>> {
  const from = new Date(`${year}-01-01T00:00:00Z`);
  const to = new Date(`${year + 1}-01-01T00:00:00Z`);
  const user = await db.user.findUnique({ where: { employeeId }, select: { id: true } });
  const [reports, incidents, sheets] = await Promise.all([
    user ? db.jobDailyReport.findMany({ where: { reportedById: user.id, date: { gte: from, lt: to } }, select: { date: true, sqmDone: true } }) : Promise.resolve([]),
    db.incidentReport.count({ where: { employeeId, kind: "INCIDENT", occurredAt: { gte: from, lt: to } } }),
    db.timesheet.findMany({ where: { employeeId, date: { gte: from, lt: to }, isRestDay: false, onLeave: false }, select: { isAbsent: true, minutesLate: true } }),
  ]);
  const days = new Set(reports.map((r) => r.date.toISOString().slice(0, 10))).size;
  const sqm = reports.reduce((a, r) => a + sqmOf(r.sqmDone), 0);
  const present = sheets.filter((s) => !s.isAbsent).length;
  return {
    sqmPerDay: days ? Math.round((sqm / days) * 10) / 10 : null,
    safetyIncidents: incidents,
    reworkRate: null,
    attendance: sheets.length ? Math.round((present / sheets.length) * 1000) / 10 : null,
    punctuality: sheets.length ? sheets.filter((s) => s.minutesLate > 0).length : null,
  };
}
