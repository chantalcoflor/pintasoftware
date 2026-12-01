import "server-only";

import { db } from "@/lib/db";

import { monthOf, monthsBetween } from "../aggregate";
import type { ReportDef } from "../types";

import { dateRange, departmentNames, instantRange, num, ymdOf } from "./common";

/** Current, approved-or-later payslips whose pay date falls in the range. */
function slipsPaidIn(from: string, to: string, departmentId?: string) {
  return db.payslip.findMany({
    where: { run: { isCurrent: true, status: { in: ["APPROVED", "PAID", "LOCKED"] }, period: { payDate: dateRange(from, to) } }, ...(departmentId ? { employee: { departmentId } } : {}) },
    select: {
      grossCentavos: true,
      overtimeCentavos: true,
      sssEeCentavos: true,
      sssErCentavos: true,
      sssEcCentavos: true,
      philhealthEeCentavos: true,
      philhealthErCentavos: true,
      pagibigEeCentavos: true,
      pagibigErCentavos: true,
      withholdingTaxCentavos: true,
      employee: { select: { departmentId: true } },
      run: { select: { period: { select: { payDate: true } } } },
    },
  });
}

const employerShare = (s: { sssErCentavos: number; sssEcCentavos: number; philhealthErCentavos: number; pagibigErCentavos: number }) => s.sssErCentavos + s.sssEcCentavos + s.philhealthErCentavos + s.pagibigErCentavos;

export const PAYROLL_REPORTS: ReportDef[] = [
  {
    key: "payroll-cost",
    group: "payroll",
    title: "Payroll cost by department",
    description: "Gross pay plus employer contributions, by department and month (pay date).",
    permission: "payroll.view",
    byDepartment: true,
    async run(f) {
      const [slips, names] = await Promise.all([slipsPaidIn(f.from, f.to, f.departmentId), departmentNames()]);
      const months = monthsBetween(f.from, f.to);
      const depts = [...new Set(slips.map((s) => names.get(s.employee.departmentId) ?? "—"))].sort();
      const rows = months.map((m) => {
        const r: Record<string, string | number> = { month: m };
        let total = 0;
        for (const d of depts) {
          const v = slips.filter((s) => monthOf(ymdOf(s.run.period.payDate)) === m && (names.get(s.employee.departmentId) ?? "—") === d).reduce((a, s) => a + s.grossCentavos + employerShare(s), 0);
          r[d] = v;
          total += v;
        }
        r.total = total;
        return r;
      });
      return {
        columns: [{ key: "month", label: "Month" }, ...depts.map((d) => ({ key: d, label: d, kind: "money" as const })), { key: "total", label: "Total", kind: "money" }],
        rows,
        chart: { type: "bar", x: "month", series: depts.map((d) => ({ key: d, label: d })), stacked: true, money: true },
      };
    },
  },
  {
    key: "job-costs",
    group: "payroll",
    title: "Costs by job order",
    description: "Labor and other costs booked to job orders, plus materials issued to them.",
    permission: "payroll.view",
    async run(f) {
      const [costs, issues] = await Promise.all([
        db.jobCost.findMany({ where: { date: dateRange(f.from, f.to) }, select: { amountCentavos: true, jobOrder: { select: { number: true, title: true } } } }),
        db.stockMovement.findMany({ where: { type: "ISSUE", jobOrderId: { not: null }, occurredAt: instantRange(f.from, f.to) }, select: { totalCostCentavos: true, jobOrder: { select: { number: true, title: true } } } }),
      ]);
      const by = new Map<string, { job: string; costs: number; materials: number }>();
      for (const c of costs) {
        const k = c.jobOrder.number;
        const r = by.get(k) ?? { job: `${k} · ${c.jobOrder.title}`, costs: 0, materials: 0 };
        r.costs += c.amountCentavos;
        by.set(k, r);
      }
      for (const m of issues) {
        if (!m.jobOrder) continue;
        const k = m.jobOrder.number;
        const r = by.get(k) ?? { job: `${k} · ${m.jobOrder.title}`, costs: 0, materials: 0 };
        r.materials += Math.abs(m.totalCostCentavos);
        by.set(k, r);
      }
      const rows = [...by.values()].map((r) => ({ ...r, total: r.costs + r.materials })).sort((a, b) => b.total - a.total);
      return {
        columns: [
          { key: "job", label: "Job order" },
          { key: "costs", label: "Labor and other", kind: "money" },
          { key: "materials", label: "Materials", kind: "money" },
          { key: "total", label: "Total", kind: "money" },
        ],
        rows,
        chart: { type: "bar", x: "job", series: [{ key: "costs", label: "Labor and other" }, { key: "materials", label: "Materials" }], stacked: true, money: true },
      };
    },
  },
  {
    key: "overtime",
    group: "payroll",
    title: "Overtime trend",
    description: "Overtime hours (timesheets) and overtime pay (payslips) by month.",
    permission: "payroll.view",
    byDepartment: true,
    async run(f) {
      const [slips, sheets] = await Promise.all([
        slipsPaidIn(f.from, f.to, f.departmentId),
        db.timesheet.findMany({ where: { date: dateRange(f.from, f.to), ...(f.departmentId ? { employee: { departmentId: f.departmentId } } : {}) }, select: { date: true, hoursOT: true } }),
      ]);
      const rows = monthsBetween(f.from, f.to).map((m) => ({
        month: m,
        hours: Math.round(sheets.filter((t) => monthOf(ymdOf(t.date)) === m).reduce((a, t) => a + num(t.hoursOT), 0) * 100) / 100,
        pay: slips.filter((s) => monthOf(ymdOf(s.run.period.payDate)) === m).reduce((a, s) => a + s.overtimeCentavos, 0),
      }));
      return {
        columns: [
          { key: "month", label: "Month" },
          { key: "hours", label: "OT hours", kind: "number" },
          { key: "pay", label: "OT pay", kind: "money" },
        ],
        rows,
        chart: { type: "line", x: "month", series: [{ key: "hours", label: "OT hours" }] },
      };
    },
  },
  {
    key: "contributions",
    group: "payroll",
    title: "Contributions and tax",
    description: "SSS, PhilHealth and Pag-IBIG (employee and employer) and tax withheld, by month.",
    permission: "payroll.view",
    async run(f) {
      const slips = await slipsPaidIn(f.from, f.to);
      const rows = monthsBetween(f.from, f.to).map((m) => {
        const s = slips.filter((x) => monthOf(ymdOf(x.run.period.payDate)) === m);
        const sum = (g: (x: (typeof s)[number]) => number) => s.reduce((a, x) => a + g(x), 0);
        return {
          month: m,
          sss: sum((x) => x.sssEeCentavos + x.sssErCentavos + x.sssEcCentavos),
          philhealth: sum((x) => x.philhealthEeCentavos + x.philhealthErCentavos),
          pagibig: sum((x) => x.pagibigEeCentavos + x.pagibigErCentavos),
          tax: sum((x) => x.withholdingTaxCentavos),
        };
      });
      return {
        columns: [
          { key: "month", label: "Month" },
          { key: "sss", label: "SSS (EE+ER+EC)", kind: "money" },
          { key: "philhealth", label: "PhilHealth (EE+ER)", kind: "money" },
          { key: "pagibig", label: "Pag-IBIG (EE+ER)", kind: "money" },
          { key: "tax", label: "Tax withheld", kind: "money" },
        ],
        rows,
        chart: { type: "bar", x: "month", series: [{ key: "sss", label: "SSS" }, { key: "philhealth", label: "PhilHealth" }, { key: "pagibig", label: "Pag-IBIG" }, { key: "tax", label: "Tax" }], stacked: true, money: true },
      };
    },
  },
];
