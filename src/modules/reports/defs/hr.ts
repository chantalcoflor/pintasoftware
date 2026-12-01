import "server-only";

import { db } from "@/lib/db";

import { countBy, pct, TENURE_BANDS, tenureBand, turnoverRate, yearsBetween } from "../aggregate";
import type { ReportDef } from "../types";

import { dateRange, departmentNames, num, ymdOf } from "./common";

/** Employees on the payroll on a given day (hired by then and not yet separated). */
async function employedOn(day: string, departmentId?: string) {
  const d = new Date(`${day}T00:00:00Z`);
  return db.employee.findMany({
    where: { dateHired: { lte: d }, OR: [{ separationDate: null }, { separationDate: { gt: d } }], ...(departmentId ? { departmentId } : {}) },
    select: { id: true, departmentId: true, status: true, dateHired: true },
  });
}

export const HR_REPORTS: ReportDef[] = [
  {
    key: "headcount",
    group: "hr",
    title: "Headcount",
    description: "Employees on the payroll at the end of the range, by department and status.",
    permission: "hr.view",
    byDepartment: true,
    async run(f) {
      const [emps, names] = await Promise.all([employedOn(f.to, f.departmentId), departmentNames()]);
      const byDept = new Map<string, Record<string, number>>();
      for (const e of emps) {
        const r = byDept.get(e.departmentId) ?? {};
        r[e.status] = (r[e.status] ?? 0) + 1;
        byDept.set(e.departmentId, r);
      }
      const rows = [...byDept.entries()]
        .map(([id, r]) => ({ department: names.get(id) ?? "—", regular: r.REGULAR ?? 0, probationary: r.PROBATIONARY ?? 0, other: (r.CONTRACTUAL ?? 0) + (r.PROJECT_BASED ?? 0) + (r.ON_HOLD ?? 0), total: Object.values(r).reduce((a, b) => a + b, 0) }))
        .sort((a, b) => b.total - a.total);
      return {
        columns: [
          { key: "department", label: "Department" },
          { key: "regular", label: "Regular", kind: "number" },
          { key: "probationary", label: "Probationary", kind: "number" },
          { key: "other", label: "Contractual / project / on hold", kind: "number" },
          { key: "total", label: "Total", kind: "number" },
        ],
        rows,
        chart: { type: "bar", x: "department", series: [{ key: "regular", label: "Regular" }, { key: "probationary", label: "Probationary" }, { key: "other", label: "Other" }], stacked: true },
        note: `${emps.length} employees on ${f.to}.`,
      };
    },
  },
  {
    key: "turnover",
    group: "hr",
    title: "Turnover",
    description: "Separations in the range by reason, and the turnover rate.",
    permission: "hr.view",
    byDepartment: true,
    async run(f) {
      const [opening, closing, seps] = await Promise.all([
        employedOn(f.from, f.departmentId),
        employedOn(f.to, f.departmentId),
        db.employee.findMany({ where: { separationDate: dateRange(f.from, f.to), ...(f.departmentId ? { departmentId: f.departmentId } : {}) }, select: { separationReason: true, status: true } }),
      ]);
      const by = countBy(seps, (s) => (s.separationReason ?? s.status).toLowerCase().replace(/_/g, " "));
      return {
        columns: [
          { key: "reason", label: "Reason" },
          { key: "count", label: "Separations", kind: "number" },
        ],
        rows: [...by.entries()].map(([reason, count]) => ({ reason, count })),
        chart: { type: "pie", x: "reason", series: [{ key: "count", label: "Separations" }] },
        note: `Turnover ${turnoverRate(seps.length, opening.length, closing.length)}%: ${seps.length} separations, headcount ${opening.length} → ${closing.length}.`,
      };
    },
  },
  {
    key: "tenure",
    group: "hr",
    title: "Tenure",
    description: "How long current employees have been with CPPMI.",
    permission: "hr.view",
    byDepartment: true,
    async run(f) {
      const emps = await employedOn(f.to, f.departmentId);
      const by = countBy(emps, (e) => tenureBand(yearsBetween(ymdOf(e.dateHired), f.to)));
      return {
        columns: [
          { key: "band", label: "Years of service" },
          { key: "count", label: "Employees", kind: "number" },
          { key: "share", label: "Share", kind: "percent" },
        ],
        rows: TENURE_BANDS.map((band) => ({ band, count: by.get(band) ?? 0, share: pct(by.get(band) ?? 0, emps.length) })),
        chart: { type: "bar", x: "band", series: [{ key: "count", label: "Employees" }] },
      };
    },
  },
  {
    key: "probation",
    group: "hr",
    title: "Probation outcomes",
    description: "Probation evaluations in the range by recommendation.",
    permission: "hr.view",
    async run(f) {
      const evals = await db.probationEvaluation.findMany({ where: { evaluatedOn: dateRange(f.from, f.to) }, select: { recommendation: true, averageScore: true } });
      const by = new Map<string, { count: number; score: number }>();
      for (const e of evals) {
        const k = (e.recommendation ?? "PENDING").toLowerCase().replace(/_/g, " ");
        const r = by.get(k) ?? { count: 0, score: 0 };
        r.count++;
        r.score += num(e.averageScore);
        by.set(k, r);
      }
      return {
        columns: [
          { key: "outcome", label: "Recommendation" },
          { key: "count", label: "Evaluations", kind: "number" },
          { key: "avg", label: "Average score", kind: "number" },
        ],
        rows: [...by.entries()].map(([outcome, r]) => ({ outcome, count: r.count, avg: Math.round((r.score / r.count) * 100) / 100 })),
        chart: { type: "pie", x: "outcome", series: [{ key: "count", label: "Evaluations" }] },
      };
    },
  },
  {
    key: "attendance",
    group: "hr",
    title: "Attendance and lateness",
    description: "Days worked, absences and minutes late by department.",
    permission: "hr.view",
    byDepartment: true,
    async run(f) {
      const [rows, names] = await Promise.all([
        db.timesheet.findMany({ where: { date: dateRange(f.from, f.to), isRestDay: false, ...(f.departmentId ? { employee: { departmentId: f.departmentId } } : {}) }, select: { isAbsent: true, minutesLate: true, minutesUndertime: true, onLeave: true, employee: { select: { departmentId: true } } } }),
        departmentNames(),
      ]);
      const by = new Map<string, { worked: number; absent: number; late: number; lateDays: number; undertime: number }>();
      for (const t of rows) {
        const k = names.get(t.employee.departmentId) ?? "—";
        const r = by.get(k) ?? { worked: 0, absent: 0, late: 0, lateDays: 0, undertime: 0 };
        if (t.isAbsent && !t.onLeave) r.absent++;
        else if (!t.onLeave) r.worked++;
        r.late += t.minutesLate;
        if (t.minutesLate > 0) r.lateDays++;
        r.undertime += t.minutesUndertime;
        by.set(k, r);
      }
      return {
        columns: [
          { key: "department", label: "Department" },
          { key: "worked", label: "Days worked", kind: "number" },
          { key: "absent", label: "Absences", kind: "number" },
          { key: "lateDays", label: "Days late", kind: "number" },
          { key: "late", label: "Minutes late", kind: "number" },
          { key: "undertime", label: "Minutes undertime", kind: "number" },
          { key: "lateRate", label: "Late rate", kind: "percent" },
        ],
        rows: [...by.entries()].map(([department, r]) => ({ department, ...r, lateRate: pct(r.lateDays, r.worked) })),
        chart: { type: "bar", x: "department", series: [{ key: "absent", label: "Absences" }, { key: "lateDays", label: "Days late" }] },
      };
    },
  },
  {
    key: "leave-usage",
    group: "hr",
    title: "Leave usage",
    description: "Approved leave days by type, starting in the range.",
    permission: "hr.view",
    byDepartment: true,
    async run(f) {
      const leaves = await db.leaveRequest.findMany({ where: { status: "APPROVED", startDate: dateRange(f.from, f.to), ...(f.departmentId ? { employee: { departmentId: f.departmentId } } : {}) }, select: { days: true, employeeId: true, leaveType: { select: { name: true } } } });
      const by = new Map<string, { days: number; people: Set<string>; requests: number }>();
      for (const l of leaves) {
        const r = by.get(l.leaveType.name) ?? { days: 0, people: new Set(), requests: 0 };
        r.days += num(l.days);
        r.people.add(l.employeeId);
        r.requests++;
        by.set(l.leaveType.name, r);
      }
      return {
        columns: [
          { key: "type", label: "Leave type" },
          { key: "requests", label: "Requests", kind: "number" },
          { key: "days", label: "Days", kind: "number" },
          { key: "people", label: "Employees", kind: "number" },
        ],
        rows: [...by.entries()].map(([type, r]) => ({ type, requests: r.requests, days: r.days, people: r.people.size })),
        chart: { type: "bar", x: "type", series: [{ key: "days", label: "Days" }] },
      };
    },
  },
];
