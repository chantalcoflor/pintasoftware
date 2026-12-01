import "server-only";

import { db } from "@/lib/db";

import { margin, pct, sqmOf } from "../aggregate";
import type { ReportDef } from "../types";

import { dateRange, instantRange, num } from "./common";

export const OPS_REPORTS: ReportDef[] = [
  {
    key: "job-margin",
    group: "ops",
    title: "Job margin",
    description: "Jobs completed in the range: contract against booked costs and materials issued.",
    permission: "ops.view",
    async run(f) {
      const jobs = await db.jobOrder.findMany({
        where: { status: "DONE", completedAt: instantRange(f.from, f.to) },
        select: { number: true, title: true, contractCentavos: true, customer: { select: { name: true } }, costs: { select: { amountCentavos: true } }, stockMovements: { where: { type: "ISSUE" }, select: { totalCostCentavos: true } } },
      });
      const rows = jobs.map((j) => {
        const contract = j.contractCentavos ?? 0;
        const costs = j.costs.reduce((a, c) => a + c.amountCentavos, 0) + j.stockMovements.reduce((a, m) => a + Math.abs(m.totalCostCentavos), 0);
        return { job: `${j.number} · ${j.title}`, customer: j.customer.name, contract, costs, ...margin(contract, costs) };
      });
      const tc = rows.reduce((a, r) => a + r.contract, 0);
      const tk = rows.reduce((a, r) => a + r.costs, 0);
      return {
        columns: [
          { key: "job", label: "Job order" },
          { key: "customer", label: "Customer" },
          { key: "contract", label: "Contract", kind: "money" },
          { key: "costs", label: "Costs", kind: "money" },
          { key: "margin", label: "Margin", kind: "money" },
          { key: "marginPct", label: "Margin %", kind: "percent" },
        ],
        rows,
        chart: { type: "bar", x: "job", series: [{ key: "contract", label: "Contract" }, { key: "costs", label: "Costs" }], money: true },
        note: rows.length ? `Overall margin ${margin(tc, tk).marginPct}% on ${rows.length} completed jobs.` : undefined,
      };
    },
  },
  {
    key: "sqm-per-crew",
    group: "ops",
    title: "m² applied per crew",
    description: "Square metres reported in field reports, by crew lead, and per working day.",
    permission: "ops.view",
    async run(f) {
      const reports = await db.jobDailyReport.findMany({
        where: { date: dateRange(f.from, f.to) },
        select: { date: true, sqmDone: true, jobOrder: { select: { crew: { where: { role: "LEAD" }, select: { employee: { select: { firstName: true, lastName: true } } } } } } },
      });
      const by = new Map<string, { sqm: number; days: Set<string>; reports: number }>();
      for (const r of reports) {
        const lead = r.jobOrder.crew[0]?.employee;
        const k = lead ? `${lead.lastName}, ${lead.firstName}` : "No lead assigned";
        const x = by.get(k) ?? { sqm: 0, days: new Set(), reports: 0 };
        x.sqm += sqmOf(r.sqmDone);
        x.days.add(r.date.toISOString().slice(0, 10));
        x.reports++;
        by.set(k, x);
      }
      return {
        columns: [
          { key: "crew", label: "Crew lead" },
          { key: "reports", label: "Field reports", kind: "number" },
          { key: "days", label: "Days", kind: "number" },
          { key: "sqm", label: "m² applied", kind: "number" },
          { key: "perDay", label: "m² per day", kind: "number" },
        ],
        rows: [...by.entries()].map(([crew, x]) => ({ crew, reports: x.reports, days: x.days.size, sqm: Math.round(x.sqm * 10) / 10, perDay: Math.round((x.sqm / Math.max(1, x.days.size)) * 10) / 10 })),
        chart: { type: "bar", x: "crew", series: [{ key: "perDay", label: "m² per day" }] },
      };
    },
  },
  {
    key: "materials-variance",
    group: "ops",
    title: "Materials variance vs quotation",
    description: "Planned quantities from the quotation against what was issued, for jobs active in the range.",
    permission: "ops.view",
    async run(f) {
      const jobs = await db.jobOrder.findMany({
        where: { OR: [{ completedAt: instantRange(f.from, f.to) }, { stockMovements: { some: { occurredAt: instantRange(f.from, f.to) } } }] },
        select: { number: true, plannedMaterials: true, stockMovements: { where: { type: "ISSUE" }, select: { qty: true, stockItem: { select: { productVariant: { select: { sku: true } } } } } } },
      });
      const rows: Array<Record<string, string | number>> = [];
      for (const j of jobs) {
        const planned = (Array.isArray(j.plannedMaterials) ? j.plannedMaterials : []) as Array<{ sku: string | null; description: string; qty: number; unit: string }>;
        for (const p of planned) {
          const used = j.stockMovements.filter((m) => p.sku && m.stockItem.productVariant?.sku === p.sku).reduce((a, m) => a + Math.abs(num(m.qty)), 0);
          rows.push({ job: j.number, material: p.description, unit: p.unit, planned: p.qty, used, variance: Math.round((used - p.qty) * 100) / 100, variancePct: pct(used - p.qty, p.qty) });
        }
      }
      return {
        columns: [
          { key: "job", label: "Job order" },
          { key: "material", label: "Material" },
          { key: "unit", label: "Unit" },
          { key: "planned", label: "Planned", kind: "number" },
          { key: "used", label: "Issued", kind: "number" },
          { key: "variance", label: "Variance", kind: "number" },
          { key: "variancePct", label: "Variance %", kind: "percent" },
        ],
        rows,
        chart: { type: "bar", x: "material", series: [{ key: "planned", label: "Planned" }, { key: "used", label: "Issued" }] },
      };
    },
  },
  {
    key: "production-output",
    group: "ops",
    title: "Production output",
    description: "Batches finished in the range by product, with QC rejections.",
    permission: "production.view",
    async run(f) {
      const batches = await db.productionBatch.findMany({ where: { finishedAt: instantRange(f.from, f.to) }, select: { status: true, qtyProduced: true, qtyPlanned: true, product: { select: { name: true, unit: true } } } });
      const by = new Map<string, { unit: string; batches: number; planned: number; produced: number; rejected: number }>();
      for (const b of batches) {
        const r = by.get(b.product.name) ?? { unit: b.product.unit, batches: 0, planned: 0, produced: 0, rejected: 0 };
        r.batches++;
        r.planned += num(b.qtyPlanned);
        r.produced += num(b.qtyProduced);
        if (b.status === "REJECTED") r.rejected++;
        by.set(b.product.name, r);
      }
      return {
        columns: [
          { key: "product", label: "Product" },
          { key: "unit", label: "Unit" },
          { key: "batches", label: "Batches", kind: "number" },
          { key: "planned", label: "Planned", kind: "number" },
          { key: "produced", label: "Produced", kind: "number" },
          { key: "yield", label: "Yield", kind: "percent" },
          { key: "rejected", label: "QC rejected", kind: "number" },
        ],
        rows: [...by.entries()].map(([product, r]) => ({ product, ...r, yield: pct(r.produced, r.planned) })),
        chart: { type: "bar", x: "product", series: [{ key: "produced", label: "Produced" }] },
      };
    },
  },
  {
    key: "stock-value",
    group: "ops",
    title: "Stock value and slow movers",
    description: "On-hand value per item and days since it last moved out (slow: 90+ days).",
    permission: "inventory.view",
    async run(f) {
      const items = await db.stockItem.findMany({
        where: { isActive: true },
        select: { sku: true, name: true, unit: true, qtyOnHand: true, unitCostCentavos: true, movements: { where: { type: { in: ["ISSUE", "SALE", "PRODUCTION_OUT"] } }, orderBy: { occurredAt: "desc" }, take: 1, select: { occurredAt: true } } },
      });
      const end = new Date(`${f.to}T23:59:59+08:00`).getTime();
      const rows = items
        .map((i) => {
          const last = i.movements[0]?.occurredAt;
          const idle = last ? Math.floor((end - last.getTime()) / 86_400_000) : null;
          const qty = num(i.qtyOnHand);
          return { sku: i.sku, item: i.name, unit: i.unit, qty, value: Math.round(qty * i.unitCostCentavos), idleDays: idle ?? "never", slow: qty > 0 && (idle === null || idle >= 90) ? "slow" : "" };
        })
        .sort((a, b) => b.value - a.value);
      const total = rows.reduce((a, r) => a + r.value, 0);
      return {
        columns: [
          { key: "sku", label: "SKU" },
          { key: "item", label: "Item" },
          { key: "unit", label: "Unit" },
          { key: "qty", label: "On hand", kind: "number" },
          { key: "value", label: "Value", kind: "money" },
          { key: "idleDays", label: "Days since last issue" },
          { key: "slow", label: "Slow mover" },
        ],
        rows,
        chart: { type: "bar", x: "item", series: [{ key: "value", label: "Value" }], money: true },
        note: `Stock value ${new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(total / 100)}; ${rows.filter((r) => r.slow).length} slow movers.`,
      };
    },
  },
];
