import "server-only";

import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";

import { funnel, median, monthOf, monthsBetween, pct } from "../aggregate";
import type { ReportDef } from "../types";

import { dateRange, instantRange } from "./common";

const label = (s: string) => s.toLowerCase().replace(/_/g, " ");

export const SALES_REPORTS: ReportDef[] = [
  {
    key: "leads-by-source",
    group: "sales",
    title: "Leads by source",
    description: "New leads in the range by source, with how many were won.",
    permission: "crm.view",
    async run(f) {
      const leads = await db.lead.findMany({ where: { createdAt: instantRange(f.from, f.to), deletedAt: null }, select: { source: true, status: true, valueCentavos: true } });
      const by = new Map<string, { leads: number; won: number; lost: number; value: number }>();
      for (const l of leads) {
        const r = by.get(l.source) ?? { leads: 0, won: 0, lost: 0, value: 0 };
        r.leads++;
        if (l.status === "WON") {
          r.won++;
          r.value += l.valueCentavos ?? 0;
        }
        if (l.status === "LOST") r.lost++;
        by.set(l.source, r);
      }
      return {
        columns: [
          { key: "source", label: "Source" },
          { key: "leads", label: "Leads", kind: "number" },
          { key: "won", label: "Won", kind: "number" },
          { key: "lost", label: "Lost", kind: "number" },
          { key: "conversion", label: "Conversion", kind: "percent" },
          { key: "value", label: "Won value", kind: "money" },
        ],
        rows: [...by.entries()].map(([source, r]) => ({ source: label(source), ...r, conversion: pct(r.won, r.leads) })).sort((a, b) => b.leads - a.leads),
        chart: { type: "bar", x: "source", series: [{ key: "leads", label: "Leads" }, { key: "won", label: "Won" }] },
      };
    },
  },
  {
    key: "funnel",
    group: "sales",
    title: "Conversion by stage",
    description: "How many of the range's leads reached each stage.",
    permission: "crm.view",
    async run(f) {
      const leads = await db.lead.findMany({ where: { createdAt: instantRange(f.from, f.to), deletedAt: null }, select: { status: true } });
      const stages = funnel(leads.map((l) => l.status));
      return {
        columns: [
          { key: "stage", label: "Stage" },
          { key: "reached", label: "Leads", kind: "number" },
          { key: "ofAll", label: "Of all leads", kind: "percent" },
          { key: "fromPrev", label: "From previous stage", kind: "percent" },
        ],
        rows: stages.map((s, i) => ({ stage: label(s.stage), reached: s.reached, ofAll: pct(s.reached, stages[0]!.reached), fromPrev: i ? pct(s.reached, stages[i - 1]!.reached) : 100 })),
        chart: { type: "bar", x: "stage", series: [{ key: "reached", label: "Leads" }] },
        note: `${leads.filter((l) => l.status === "LOST").length} lost.`,
      };
    },
  },
  {
    key: "response-time",
    group: "sales",
    title: "Response time vs SLA",
    description: "First response time to new conversations, by channel.",
    permission: "crm.view",
    async run(f) {
      const convs = await db.conversation.findMany({ where: { createdAt: instantRange(f.from, f.to) }, select: { channel: true, createdAt: true, firstRespondedAt: true, firstResponseDueAt: true } });
      const by = new Map<string, { total: number; answered: number; inSla: number; minutes: number[] }>();
      for (const c of convs) {
        const r = by.get(c.channel) ?? { total: 0, answered: 0, inSla: 0, minutes: [] };
        r.total++;
        if (c.firstRespondedAt) {
          r.answered++;
          r.minutes.push(Math.round((c.firstRespondedAt.getTime() - c.createdAt.getTime()) / 60_000));
          if (!c.firstResponseDueAt || c.firstRespondedAt <= c.firstResponseDueAt) r.inSla++;
        }
        by.set(c.channel, r);
      }
      return {
        columns: [
          { key: "channel", label: "Channel" },
          { key: "total", label: "Conversations", kind: "number" },
          { key: "answered", label: "Answered", kind: "number" },
          { key: "median", label: "Median minutes", kind: "number" },
          { key: "sla", label: "Within SLA", kind: "percent" },
        ],
        rows: [...by.entries()].map(([channel, r]) => ({ channel: label(channel), total: r.total, answered: r.answered, median: median(r.minutes), sla: pct(r.inSla, r.total) })),
        chart: { type: "bar", x: "channel", series: [{ key: "sla", label: "Within SLA (%)" }] },
      };
    },
  },
  {
    key: "quotations",
    group: "sales",
    title: "Quotations sent, won and lost",
    description: "Quotations by month sent, with outcomes and the reasons deals were lost.",
    permission: "crm.view",
    async run(f) {
      const qs = await db.quotation.findMany({ where: { sentAt: instantRange(f.from, f.to) }, select: { sentAt: true, status: true, totalCentavos: true, lead: { select: { lostReason: true } } } });
      const rows = monthsBetween(f.from, f.to).map((m) => {
        const q = qs.filter((x) => x.sentAt && monthOf(toManilaYmd(x.sentAt)) === m);
        const won = q.filter((x) => x.status === "ACCEPTED");
        return { month: m, sent: q.length, won: won.length, lost: q.filter((x) => x.status === "REJECTED" || x.status === "EXPIRED").length, open: q.filter((x) => x.status === "SENT").length, wonValue: won.reduce((a, x) => a + x.totalCentavos, 0), winRate: pct(won.length, q.length) };
      });
      const reasons = new Map<string, number>();
      for (const q of qs) if (q.status === "REJECTED" || q.status === "EXPIRED") reasons.set(q.lead?.lostReason ?? (q.status === "EXPIRED" ? "Expired" : "No reason given"), (reasons.get(q.lead?.lostReason ?? (q.status === "EXPIRED" ? "Expired" : "No reason given")) ?? 0) + 1);
      return {
        columns: [
          { key: "month", label: "Month" },
          { key: "sent", label: "Sent", kind: "number" },
          { key: "won", label: "Won", kind: "number" },
          { key: "lost", label: "Lost or expired", kind: "number" },
          { key: "open", label: "Still open", kind: "number" },
          { key: "winRate", label: "Win rate", kind: "percent" },
          { key: "wonValue", label: "Won value", kind: "money" },
        ],
        rows,
        chart: { type: "bar", x: "month", series: [{ key: "won", label: "Won" }, { key: "lost", label: "Lost" }, { key: "open", label: "Open" }], stacked: true },
        note: reasons.size ? `Lost reasons: ${[...reasons.entries()].map(([r, n]) => `${r} (${n})`).join("; ")}.` : undefined,
      };
    },
  },
  {
    key: "revenue-mix",
    group: "sales",
    title: "Revenue: website orders vs projects",
    description: "Paid website orders and project invoices by month.",
    permission: "crm.view",
    async run(f) {
      const [orders, invoices] = await Promise.all([
        db.websiteOrder.findMany({ where: { paidAt: instantRange(f.from, f.to) }, select: { paidAt: true, totalCentavos: true } }),
        db.invoice.findMany({ where: { date: dateRange(f.from, f.to), status: { not: "VOID" }, websiteOrderNumber: null }, select: { date: true, totalCentavos: true, jobOrderId: true } }),
      ]);
      const rows = monthsBetween(f.from, f.to).map((m) => {
        const web = orders.filter((o) => o.paidAt && monthOf(toManilaYmd(o.paidAt)) === m).reduce((a, o) => a + o.totalCentavos, 0);
        const proj = invoices.filter((i) => monthOf(i.date.toISOString().slice(0, 10)) === m && i.jobOrderId).reduce((a, i) => a + i.totalCentavos, 0);
        const other = invoices.filter((i) => monthOf(i.date.toISOString().slice(0, 10)) === m && !i.jobOrderId).reduce((a, i) => a + i.totalCentavos, 0);
        return { month: m, web, proj, other, total: web + proj + other };
      });
      return {
        columns: [
          { key: "month", label: "Month" },
          { key: "web", label: "Website orders", kind: "money" },
          { key: "proj", label: "Project invoices", kind: "money" },
          { key: "other", label: "Other invoices", kind: "money" },
          { key: "total", label: "Total", kind: "money" },
        ],
        rows,
        chart: { type: "bar", x: "month", series: [{ key: "web", label: "Website" }, { key: "proj", label: "Projects" }, { key: "other", label: "Other" }], stacked: true, money: true },
      };
    },
  },
  {
    key: "top-customers",
    group: "sales",
    title: "Top customers",
    description: "Customers by invoiced and paid website-order value in the range.",
    permission: "crm.view",
    async run(f) {
      const [invoices, orders] = await Promise.all([
        db.invoice.findMany({ where: { date: dateRange(f.from, f.to), status: { not: "VOID" }, websiteOrderNumber: null }, select: { totalCentavos: true, customer: { select: { id: true, name: true } } } }),
        db.websiteOrder.findMany({ where: { paidAt: instantRange(f.from, f.to), customerId: { not: null } }, select: { totalCentavos: true, customer: { select: { id: true, name: true } } } }),
      ]);
      const by = new Map<string, { customer: string; invoiced: number; web: number; count: number }>();
      for (const x of [...invoices.map((i) => ({ ...i, kind: "inv" })), ...orders.map((o) => ({ ...o, kind: "web" }))]) {
        if (!x.customer) continue;
        const r = by.get(x.customer.id) ?? { customer: x.customer.name, invoiced: 0, web: 0, count: 0 };
        if (x.kind === "inv") r.invoiced += x.totalCentavos;
        else r.web += x.totalCentavos;
        r.count++;
        by.set(x.customer.id, r);
      }
      const rows = [...by.values()].map((r) => ({ ...r, total: r.invoiced + r.web })).sort((a, b) => b.total - a.total).slice(0, 20);
      return {
        columns: [
          { key: "customer", label: "Customer" },
          { key: "count", label: "Invoices and orders", kind: "number" },
          { key: "invoiced", label: "Invoiced", kind: "money" },
          { key: "web", label: "Website orders", kind: "money" },
          { key: "total", label: "Total", kind: "money" },
        ],
        rows,
        chart: { type: "bar", x: "customer", series: [{ key: "total", label: "Total" }], money: true },
      };
    },
  },
  {
    key: "agents",
    group: "sales",
    title: "Agent referrals",
    description: "Leads referred by agents in the range, won and their value.",
    permission: "crm.view",
    async run(f) {
      const leads = await db.lead.findMany({ where: { createdAt: instantRange(f.from, f.to), agentId: { not: null }, deletedAt: null }, select: { status: true, valueCentavos: true, agent: { select: { name: true, commissionRateBps: true } } } });
      const by = new Map<string, { leads: number; won: number; value: number; rate: number }>();
      for (const l of leads) {
        const k = l.agent?.name ?? "—";
        const r = by.get(k) ?? { leads: 0, won: 0, value: 0, rate: l.agent?.commissionRateBps ?? 0 };
        r.leads++;
        if (l.status === "WON") {
          r.won++;
          r.value += l.valueCentavos ?? 0;
        }
        by.set(k, r);
      }
      return {
        columns: [
          { key: "agent", label: "Agent" },
          { key: "leads", label: "Leads", kind: "number" },
          { key: "won", label: "Won", kind: "number" },
          { key: "value", label: "Won value", kind: "money" },
          { key: "commission", label: "Commission (at the agent's rate)", kind: "money" },
        ],
        // Round half-up to the centavo
        rows: [...by.entries()].map(([agent, r]) => ({ agent, leads: r.leads, won: r.won, value: r.value, commission: Math.round((r.value * r.rate) / 10_000) })),
        chart: { type: "bar", x: "agent", series: [{ key: "leads", label: "Leads" }, { key: "won", label: "Won" }] },
      };
    },
  },
];
