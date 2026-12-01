import "server-only";

import { db } from "@/lib/db";
import { addDays, formatManila, manilaStartOfDay, toManilaYmd } from "@/lib/dates";
import { sendMail } from "@/lib/email";
import { notify, usersWithRoles } from "@/lib/notify";
import { sendReply } from "@/modules/inbox/service";

import { allMatch, eventDef, fill, type Action, type Condition, type EventDef } from "./catalog";

type Payload = Record<string, unknown> & {
  /** Users "owner" points to (lead owner, quotation preparer, inspection engineer) */
  _owner?: string | null;
  /** The employee's own login, for "employee" */
  _employeeUser?: string | null;
  /** Customer contact for messages */
  _customer?: { id: string; email: string | null } | null;
  /** Record to attach tasks to and link notifications to */
  _entity: string;
  _href: string;
};

const peso = (c: number | null | undefined) => (c ?? 0) / 100;
const daysUntil = (d: Date) => Math.round((manilaStartOfDay(d.toISOString().slice(0, 10)).getTime() - manilaStartOfDay(toManilaYmd()).getTime()) / 86_400_000);

function customerInfo(c: { id: string; name: string; emails: string[]; phones: string[]; whatsappId: string | null } | null | undefined) {
  return {
    customer: c ? { name: c.name, hasEmail: c.emails.length > 0, hasWhatsApp: Boolean(c.whatsappId || c.phones.length) } : null,
    _customer: c ? { id: c.id, email: c.emails[0] ?? null } : null,
  };
}

/** Fresh facts about the record, read when the rule runs (so "still SENT" and "no reply yet" are current). */
export async function loadPayload(subject: EventDef["subject"], id: string): Promise<Payload | null> {
  switch (subject) {
    case "Lead": {
      const l = await db.lead.findUnique({ where: { id }, include: { customer: true } });
      if (!l) return null;
      return { reference: l.reference, name: l.name, source: l.source, type: l.type, status: l.status, provinceCode: l.provinceCode ?? "", value: peso(l.valueCentavos), assigned: Boolean(l.assignedToId), _owner: l.assignedToId, ...customerInfo(l.customer), _entity: "Lead", _href: `/engineering/leads?lead=${l.id}` };
    }
    case "Quotation": {
      const q = await db.quotation.findUnique({ where: { id }, include: { customer: true, lead: { select: { assignedToId: true } } } });
      if (!q) return null;
      const replied = q.sentAt ? await db.message.count({ where: { direction: "IN", sentAt: { gt: q.sentAt }, conversation: { OR: [{ customerId: q.customerId }, ...(q.leadId ? [{ leadId: q.leadId }] : [])] } } }) : 0;
      return { number: q.number, status: q.status, total: peso(q.totalCentavos), customerReplied: replied > 0, sentOn: q.sentAt ? formatManila(q.sentAt, "MMM d") : "", _owner: q.lead?.assignedToId ?? q.preparedById, ...customerInfo(q.customer), _entity: "Quotation", _href: `/engineering/quotations/${q.id}` };
    }
    case "SiteInspection": {
      const i = await db.siteInspection.findUnique({ where: { id }, include: { customer: true } });
      if (!i) return null;
      return { number: i.number, status: i.status, address: i.address ?? "", when: i.scheduledAt ? formatManila(i.scheduledAt, "EEE, MMM d 'at' h:mm a") : "", _owner: i.engineerId, ...customerInfo(i.customer), _entity: "SiteInspection", _href: `/engineering/inspections/${i.id}` };
    }
    case "JobOrder": {
      const j = await db.jobOrder.findUnique({ where: { id }, include: { customer: true } });
      if (!j) return null;
      return { number: j.number, title: j.title, status: j.status, contract: peso(j.contractCentavos), address: j.siteAddress, ...customerInfo(j.customer), _entity: "JobOrder", _href: `/engineering/jobs/${j.id}` };
    }
    case "Warranty": {
      const w = await db.warranty.findUnique({ where: { id }, include: { jobOrder: { include: { customer: true } } } });
      if (!w) return null;
      return { number: w.jobOrder.number, title: w.jobOrder.title, endsOn: formatManila(w.endDate), daysLeft: daysUntil(w.endDate), ...customerInfo(w.jobOrder.customer), _entity: "JobOrder", _href: `/engineering/jobs/${w.jobOrderId}` };
    }
    case "EmployeeDocument": {
      const d = await db.employeeDocument.findUnique({ where: { id }, include: { employee: { include: { user: { select: { id: true } } } } } });
      if (!d || !d.expiresAt) return null;
      return { documentType: d.type, document: d.title ?? d.type.toLowerCase().replace(/_/g, " "), employee: `${d.employee.firstName} ${d.employee.lastName}`, expiresOn: formatManila(d.expiresAt), daysLeft: daysUntil(d.expiresAt), _employeeUser: d.employee.user?.id ?? null, _entity: "Employee", _href: `/admin/hr/employees/${d.employeeId}?tab=documents` };
    }
    case "Employee": {
      const e = await db.employee.findUnique({ where: { id }, include: { department: true, user: { select: { id: true } }, supervisor: { include: { user: { select: { id: true } } } } } });
      if (!e) return null;
      return { employee: `${e.firstName} ${e.lastName}`, department: e.department.name, status: e.status, hiredOn: formatManila(e.dateHired), probationEnds: e.probationEndDate ? formatManila(e.probationEndDate) : "", _owner: e.supervisor?.user?.id ?? null, _employeeUser: e.user?.id ?? null, _entity: "Employee", _href: `/admin/hr/employees/${e.id}` };
    }
    case "LeaveRequest": {
      const l = await db.leaveRequest.findUnique({ where: { id }, include: { leaveType: true, employee: { include: { department: true, user: { select: { id: true } }, supervisor: { include: { user: { select: { id: true } } } } } } } });
      if (!l) return null;
      return { employee: `${l.employee.firstName} ${l.employee.lastName}`, department: l.employee.department.name, leaveType: l.leaveType.name, days: Number(l.days), from: formatManila(l.startDate), to: formatManila(l.endDate), _owner: l.employee.supervisor?.user?.id ?? null, _employeeUser: l.employee.user?.id ?? null, _entity: "LeaveRequest", _href: "/admin/leave" };
    }
    case "StockItem": {
      const s = await db.stockItem.findUnique({ where: { id } });
      if (!s) return null;
      return { sku: s.sku, item: s.name, itemType: s.itemType, onHand: Number(s.qtyOnHand), reorderPoint: Number(s.reorderPoint), unit: s.unit, _entity: "StockItem", _href: "/engineering/inventory" };
    }
    case "PayrollRun": {
      const r = await db.payrollRun.findUnique({ where: { id }, include: { period: true, _count: { select: { payslips: true } } } });
      if (!r) return null;
      return { code: r.period.code, employees: r._count.payslips, payDate: formatManila(r.period.payDate), _entity: "PayrollRun", _href: `/admin/payroll/runs/${r.id}` };
    }
  }
}

async function recipients(to: string | undefined, p: Payload): Promise<string[]> {
  if (!to) return [];
  if (to === "owner") return p._owner ? [p._owner] : [];
  if (to === "employee") return p._employeeUser ? [p._employeeUser] : [];
  if (to.startsWith("role:")) return usersWithRoles([to.slice(5)]);
  if (to.startsWith("user:")) return [to.slice(5)];
  return [];
}

/** A person picks it up when a customer message can't be sent automatically. */
async function fallbackTask(p: Payload, subjectId: string, text: string, why: string) {
  const owner = p._owner ?? null;
  await db.activity.create({ data: { type: "TASK", entity: p._entity, entityId: subjectId, title: `Send to the customer (${why})`, body: text, dueAt: new Date(), ownerId: owner, roleKey: owner ? null : "ENGINEERING" } });
  return `task created (${why})`;
}

async function customerConversation(customerId: string, channel?: "WHATSAPP") {
  return db.conversation.findFirst({ where: { customerId, ...(channel ? { channel } : { channel: { notIn: ["PHONE", "INTERNAL_NOTE"] } }) }, orderBy: { lastMessageAt: "desc" } });
}

export async function runAction(a: Action, p: Payload, subjectId: string): Promise<string> {
  const title = fill(a.title ?? "", p).trim();
  const body = fill(a.body ?? "", p).trim();
  switch (a.type) {
    case "notify": {
      const ids = await recipients(a.to, p);
      await notify(ids, { kind: "automation", title: title || "Automation", body, href: p._href });
      return `notified ${ids.length}`;
    }
    case "task": {
      const ids = await recipients(a.to, p);
      const due = new Date(Date.now() + (a.dueInDays ?? 0) * 86_400_000);
      const role = a.to?.startsWith("role:") ? a.to.slice(5) : null;
      if (role) await db.activity.create({ data: { type: "TASK", entity: p._entity, entityId: subjectId, title: title || "Follow up", body, dueAt: due, roleKey: role } });
      else for (const id of ids.length ? ids : [null]) await db.activity.create({ data: { type: "TASK", entity: p._entity, entityId: subjectId, title: title || "Follow up", body, dueAt: due, ownerId: id, roleKey: id ? null : "ENGINEERING" } });
      return "task created";
    }
    case "email": {
      if (a.to === "customer") {
        if (!p._customer?.email) return fallbackTask(p, subjectId, body, "no e-mail on file");
        await sendMail({ to: p._customer.email, subject: title || "A message from CPPMI", text: body });
        await db.activity.create({ data: { type: "EMAIL", entity: p._entity, entityId: subjectId, title: `Automatic e-mail: ${title}`, body, doneAt: new Date() } });
        return "e-mailed the customer";
      }
      const ids = await recipients(a.to, p);
      const users = await db.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { email: true } });
      for (const u of users) await sendMail({ to: u.email, subject: title || "Pinta automation", text: `${body}\n\n${process.env.APP_URL ?? ""}${p._href}` });
      return `e-mailed ${users.length}`;
    }
    case "message_customer": {
      if (!p._customer) return "no customer";
      const conv = await customerConversation(p._customer.id);
      if (!conv) return fallbackTask(p, subjectId, body, "no conversation yet");
      try {
        await sendReply(conv.id, { body, auto: true }, null);
        return `queued on ${conv.channel.toLowerCase()}`;
      } catch (e) {
        return fallbackTask(p, subjectId, body, e instanceof Error ? e.message : "couldn't send");
      }
    }
    case "whatsapp_template": {
      if (!p._customer) return "no customer";
      const conv = await customerConversation(p._customer.id, "WHATSAPP");
      if (!conv || !a.template) return fallbackTask(p, subjectId, body || `WhatsApp template ${a.template ?? ""}`, "no WhatsApp conversation");
      await sendReply(conv.id, { body: body || `[template ${a.template}]`, template: { name: a.template, language: a.language ?? "en", params: p.customer && typeof p.customer === "object" ? [String((p.customer as { name?: string }).name ?? "")] : [] }, auto: true }, null);
      return "WhatsApp template queued";
    }
    case "assign": {
      if (p._entity !== "Lead" || !a.userId) return "nothing to assign";
      await db.lead.update({ where: { id: subjectId }, data: { assignedToId: a.userId } });
      await notify([a.userId], { kind: "automation", title: title || "A lead was assigned to you", body, href: p._href });
      return "assigned";
    }
    case "event": {
      const day = addDays(toManilaYmd(), a.dueInDays ?? 1);
      await db.calendarEvent.create({ data: { title: title || "Follow up", description: body, start: manilaStartOfDay(day), end: manilaStartOfDay(addDays(day, 1)), allDay: true, type: "OTHER", visibility: "ALL", sourceType: "Automation", sourceId: subjectId, departmentIds: [], roleKeys: [], attendeeIds: (await recipients(a.to, p)).slice(0, 20), reminders: [] } });
      return `event on ${day}`;
    }
  }
}

async function execute(runId: string) {
  const run = await db.automationRun.findUnique({ where: { id: runId }, include: { rule: true } });
  if (!run || run.status !== "PENDING") return;
  const def = eventDef(run.event);
  const payload = def ? await loadPayload(def.subject, run.subjectId) : null;
  if (!payload || !run.rule.isActive) {
    await db.automationRun.update({ where: { id: run.id }, data: { status: "SKIPPED", result: payload ? "rule turned off" : "record gone", ranAt: new Date() } });
    return;
  }
  if (!allMatch(run.rule.conditions as unknown as Condition[], payload)) {
    await db.automationRun.update({ where: { id: run.id }, data: { status: "SKIPPED", result: "conditions no longer met", ranAt: new Date() } });
    return;
  }
  const results: string[] = [];
  try {
    for (const a of run.rule.actions as unknown as Action[]) results.push(await runAction(a, payload, run.subjectId));
    await db.automationRun.update({ where: { id: run.id }, data: { status: "DONE", result: results.join("; ").slice(0, 1000), ranAt: new Date() } });
  } catch (e) {
    await db.automationRun.update({ where: { id: run.id }, data: { status: "FAILED", result: [...results, e instanceof Error ? e.message : String(e)].join("; ").slice(0, 1000), ranAt: new Date() } });
  }
  await db.automationRule.update({ where: { id: run.ruleId }, data: { lastRunAt: new Date() } });
}

/**
 * Something happened. Every active rule on this event gets a run: immediate rules check their
 * conditions now (and leave no trace when they don't match, so a daily event can match later);
 * delayed rules wait and check the conditions on the fresh record when they come due.
 */
export async function emitEvent(event: string, subjectId: string, dedupe = subjectId) {
  const def = eventDef(event);
  if (!def) return 0;
  const rules = await db.automationRule.findMany({ where: { event, isActive: true } });
  if (!rules.length) return 0;
  const payload = await loadPayload(def.subject, subjectId);
  if (!payload) return 0;
  let fired = 0;
  for (const rule of rules) {
    if (rule.delayMinutes === 0 && !allMatch(rule.conditions as unknown as Condition[], payload)) continue;
    const dedupeKey = `${event}:${dedupe}`;
    const exists = await db.automationRun.findUnique({ where: { ruleId_dedupeKey: { ruleId: rule.id, dedupeKey } } });
    if (exists) continue;
    const { _customer, _owner, _employeeUser, ...shown } = payload;
    void _customer;
    void _owner;
    void _employeeUser;
    const run = await db.automationRun.create({ data: { ruleId: rule.id, event, subjectType: def.subject, subjectId, dedupeKey, payload: shown as never, dueAt: new Date(Date.now() + rule.delayMinutes * 60_000) } }).catch(() => null);
    if (!run) continue;
    fired++;
    if (rule.delayMinutes === 0) await execute(run.id);
  }
  return fired;
}

/** Safe to call from any service: never throws into the caller. */
export function fireAndForget(event: string, subjectId: string, dedupe?: string) {
  return emitEvent(event, subjectId, dedupe).catch((e: unknown) => console.error("automation", event, e));
}

/** Run delayed automations that are due. */
export async function runDue(limit = 50) {
  const due = await db.automationRun.findMany({ where: { status: "PENDING", dueAt: { lte: new Date() } }, orderBy: { dueAt: "asc" }, take: limit, select: { id: true } });
  for (const r of due) await execute(r.id);
  return due.length;
}

/** Morning scan for date-based events. Each record fires once per rule (the run's dedupe key). */
export async function dailyScan() {
  const today = toManilaYmd();
  const at = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
  let n = 0;
  const tomorrow = addDays(today, 1);
  for (const i of await db.siteInspection.findMany({ where: { status: { in: ["TENTATIVE", "SCHEDULED"] }, scheduledAt: { gte: manilaStartOfDay(tomorrow), lt: manilaStartOfDay(addDays(tomorrow, 1)) } }, select: { id: true } })) n += await emitEvent("inspection.tomorrow", i.id, `${i.id}:${tomorrow}`);
  for (const e of await db.employee.findMany({ where: { status: "PROBATIONARY", dateHired: { lte: at(addDays(today, -150)), gte: at(addDays(today, -157)) } }, select: { id: true } })) n += await emitEvent("probation.day150", e.id);
  for (const d of await db.employeeDocument.findMany({ where: { deletedAt: null, expiresAt: { gte: at(today), lte: at(addDays(today, 90)) } }, select: { id: true, expiresAt: true } })) n += await emitEvent("document.expiring", d.id, `${d.id}:${d.expiresAt!.toISOString().slice(0, 10)}`);
  for (const w of await db.warranty.findMany({ where: { endDate: { gte: at(today), lte: at(addDays(today, 120)) } }, select: { id: true } })) n += await emitEvent("warranty.expiring", w.id);
  const low = await db.$queryRaw<Array<{ id: string }>>`SELECT id FROM "StockItem" WHERE "isActive" AND "reorderPoint" > 0 AND "qtyOnHand" <= "reorderPoint"`;
  for (const s of low) n += await emitEvent("stock.low", s.id, `${s.id}:${today.slice(0, 7)}`);
  return n;
}
