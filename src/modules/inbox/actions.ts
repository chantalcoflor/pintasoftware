"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { isYmd } from "@/lib/dates";
import { CrmError, orderAction, setLeadStatus, type OrderAction } from "@/modules/crm/website";

import { InboxError, assignConversation, logCall, markRead, mergeCustomers, sendReply, setConversationStatus } from "./service";

export interface ActionResult {
  ok: boolean;
  message?: string;
  error?: string;
  id?: string;
}

const id = z.string().min(1).max(40);

async function wrap(fn: () => Promise<ActionResult>, fallback: string, paths: string[] = ["/engineering/inbox"]): Promise<ActionResult> {
  try {
    const r = await fn();
    for (const p of paths) revalidatePath(p);
    return r;
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? fallback };
    if (e instanceof InboxError || e instanceof CrmError || e instanceof AuthError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: fallback };
  }
}

const replySchema = z.object({
  body: z.string().max(4000),
  internalNote: z.boolean().optional(),
  close: z.boolean().optional(),
  template: z.object({ name: z.string().min(1).max(120), language: z.string().min(2).max(10), params: z.array(z.string().max(200)).max(10).optional() }).nullable().optional(),
});

export async function replyAction(conversationId: string, input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("inbox.reply");
  return wrap(async () => {
    const v = replySchema.parse(input);
    const m = await sendReply(id.parse(conversationId), v, user.id);
    const failed = (await db.message.findUnique({ where: { id: m.id }, select: { error: true } }))?.error;
    return failed ? { ok: true, message: `Saved, but not delivered yet: ${failed}` } : { ok: true, message: v.internalNote ? "Note added." : v.close ? "Sent and closed." : "Sent." };
  }, "Couldn't send the reply.");
}

export async function assignAction(conversationId: string, userId: string | null): Promise<ActionResult> {
  const { user } = await requirePermission("inbox.reply");
  return wrap(async () => {
    await assignConversation(id.parse(conversationId), userId ? id.parse(userId) : null, user.id);
    return { ok: true, message: userId ? "Assigned." : "Unassigned." };
  }, "Couldn't assign.");
}

export async function statusAction(conversationId: string, status: string, snoozeHours?: number): Promise<ActionResult> {
  const { user } = await requirePermission("inbox.reply");
  return wrap(async () => {
    const s = z.enum(["OPEN", "PENDING", "SNOOZED", "CLOSED"]).parse(status);
    await setConversationStatus(id.parse(conversationId), s, user.id, snoozeHours ? new Date(Date.now() + snoozeHours * 3600_000) : undefined);
    return { ok: true, message: s === "CLOSED" ? "Closed." : s === "SNOOZED" ? "Snoozed." : "Reopened." };
  }, "Couldn't change the status.");
}

export async function markReadAction(conversationId: string): Promise<void> {
  await requirePermission("inbox.view");
  await markRead(id.parse(conversationId));
}

/** "Juan is replying": a short-lived marker other agents see on the thread. */
export async function typingAction(conversationId: string): Promise<void> {
  const { user } = await requirePermission("inbox.reply");
  const key = `inbox.typing.${id.parse(conversationId)}`;
  const value = { userId: user.id, name: user.name, at: Date.now() };
  await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

const callSchema = z.object({
  name: z.string().trim().min(2, "Enter the caller's name.").max(120),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().max(160).optional(),
  notes: z.string().trim().min(3, "Write what the call was about.").max(4000),
  walkIn: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
});

export async function logCallAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("inbox.reply");
  return wrap(async () => {
    const v = callSchema.parse(Object.fromEntries(fd));
    const cid = await logCall({ name: v.name, phone: v.phone || null, email: v.email || null, notes: v.notes, walkIn: v.walkIn }, user.id);
    return { ok: true, message: "Call logged.", id: cid };
  }, "Couldn't log the call.");
}

export async function mergeCustomerAction(fromId: string, intoId: string): Promise<ActionResult> {
  const { user } = await requirePermission("crm.manage");
  return wrap(async () => {
    await mergeCustomers(id.parse(fromId), id.parse(intoId), user.id);
    return { ok: true, message: "Customers merged." };
  }, "Couldn't merge the customers.");
}

export async function tagCustomerAction(customerId: string, tags: string[]): Promise<ActionResult> {
  const { user } = await requirePermission("crm.manage");
  return wrap(async () => {
    const clean = [...new Set(z.array(z.string().trim().min(1).max(30)).max(20).parse(tags).map((t) => t.toLowerCase()))];
    const before = await db.customer.findUniqueOrThrow({ where: { id: id.parse(customerId) } });
    await db.customer.update({ where: { id: before.id }, data: { tags: clean } });
    await audit({ actorId: user.id, action: "UPDATE", entity: "Customer", entityId: before.id, before: { tags: before.tags }, after: { tags: clean } });
    return { ok: true, message: "Tags saved." };
  }, "Couldn't save the tags.");
}

// ── Leads and orders ────────────────────────────────────────────────────────

export async function leadStatusAction(leadId: string, status: string, lostReason?: string): Promise<ActionResult> {
  const { user } = await requirePermission("crm.manage");
  return wrap(
    async () => {
      const s = z.enum(["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST"]).parse(status);
      await setLeadStatus(id.parse(leadId), s, { lostReason: lostReason ?? null }, user.id);
      return { ok: true, message: `Moved to ${s.toLowerCase()}.` };
    },
    "Couldn't move the lead.",
    ["/engineering/leads", "/engineering/inbox"],
  );
}

export async function leadValueAction(leadId: string, pesos: number): Promise<ActionResult> {
  const { user } = await requirePermission("crm.manage");
  return wrap(
    async () => {
      const v = Math.round(z.number().min(0).max(100_000_000).parse(pesos) * 100);
      const before = await db.lead.findUniqueOrThrow({ where: { id: id.parse(leadId) } });
      await db.lead.update({ where: { id: before.id }, data: { valueCentavos: v } });
      await audit({ actorId: user.id, action: "UPDATE", entity: "Lead", entityId: before.id, before: { valueCentavos: before.valueCentavos }, after: { valueCentavos: v } });
      return { ok: true, message: "Value saved." };
    },
    "Couldn't save the value.",
    ["/engineering/leads"],
  );
}

const orderSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("status"), status: z.string().min(3).max(30), note: z.string().trim().max(500).optional(), notifyCustomer: z.boolean().optional() }),
  z.object({ kind: z.literal("confirmPayment"), note: z.string().trim().max(500).optional() }),
  z.object({ kind: z.literal("deliveryFee"), centavos: z.number().int().min(0).max(10_000_000) }),
  z.object({ kind: z.literal("note"), adminNotes: z.string().trim().min(1).max(5000) }),
]);

export async function orderActionAction(orderNumber: string, action: unknown): Promise<ActionResult> {
  const a = orderSchema.parse(action) as OrderAction;
  const { user } = await requirePermission(a.kind === "confirmPayment" ? ["crm.manage", "accounting.manage"] : "crm.manage");
  return wrap(
    async () => {
      await orderAction(z.string().regex(/^[A-Z0-9-]{6,40}$/).parse(orderNumber), a, user.id);
      return { ok: true, message: a.kind === "confirmPayment" ? "Payment confirmed on the website." : a.kind === "status" ? "Order updated on the website." : "Saved on the website." };
    },
    "Couldn't update the order.",
    ["/engineering/orders"],
  );
}

// ── Settings: canned replies and assignment rules ───────────────────────────

const cannedSchema = z.object({ title: z.string().trim().min(2).max(80), body: z.string().trim().min(2).max(2000), channel: z.enum(["", "EMAIL", "WHATSAPP", "MESSENGER", "VIBER", "WEBSITE_FORM"]).optional() });

export async function saveCannedAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("inbox.reply");
  return wrap(
    async () => {
      const v = cannedSchema.parse(Object.fromEntries(fd));
      const row = await db.cannedReply.create({ data: { title: v.title, body: v.body, channel: v.channel ? v.channel : null } });
      await audit({ actorId: user.id, action: "CREATE", entity: "CannedReply", entityId: row.id, after: row });
      return { ok: true, message: "Canned reply added." };
    },
    "Couldn't save the canned reply.",
    ["/engineering/inbox/settings"],
  );
}

export async function deleteCannedAction(cannedId: string): Promise<ActionResult> {
  const { user } = await requirePermission("inbox.reply");
  return wrap(
    async () => {
      const before = await db.cannedReply.delete({ where: { id: id.parse(cannedId) } });
      await audit({ actorId: user.id, action: "DELETE", entity: "CannedReply", entityId: before.id, before });
      return { ok: true, message: "Removed." };
    },
    "Couldn't remove it.",
    ["/engineering/inbox/settings"],
  );
}

const ruleSchema = z.object({
  kind: z.enum(["LEAD_TYPE", "PROVINCE", "ROUND_ROBIN"]),
  matchValue: z.string().trim().max(40).optional(),
  userIds: z.array(id).min(1, "Pick at least one person."),
});

export async function saveRuleAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("crm.manage");
  return wrap(
    async () => {
      const v = ruleSchema.parse(input);
      if (v.kind !== "ROUND_ROBIN" && !v.matchValue) throw new InboxError("Say which lead type or province this rule matches.");
      const count = await db.assignmentRule.count();
      const row = await db.assignmentRule.create({ data: { kind: v.kind, matchValue: v.matchValue || null, userIds: v.userIds, sortOrder: count } });
      await audit({ actorId: user.id, action: "CREATE", entity: "AssignmentRule", entityId: row.id, after: row });
      return { ok: true, message: "Rule added." };
    },
    "Couldn't save the rule.",
    ["/engineering/inbox/settings"],
  );
}

export async function deleteRuleAction(ruleId: string): Promise<ActionResult> {
  const { user } = await requirePermission("crm.manage");
  return wrap(
    async () => {
      const before = await db.assignmentRule.delete({ where: { id: id.parse(ruleId) } });
      await audit({ actorId: user.id, action: "DELETE", entity: "AssignmentRule", entityId: before.id, before });
      return { ok: true, message: "Rule removed." };
    },
    "Couldn't remove the rule.",
    ["/engineering/inbox/settings"],
  );
}

export async function saveInboxSettingAction(key: string, value: string): Promise<ActionResult> {
  const { user } = await requirePermission("crm.manage");
  return wrap(
    async () => {
      const k = z.enum(["inbox.firstResponseMinutes", "inbox.autoAcknowledge"]).parse(key);
      const parsed = k === "inbox.autoAcknowledge" ? value === "true" : z.coerce.number().int().min(5).max(24 * 60).parse(value);
      await db.setting.upsert({ where: { key: k }, create: { key: k, value: parsed }, update: { value: parsed } });
      await audit({ actorId: user.id, action: "UPDATE", entity: "Setting", entityId: k, after: parsed });
      return { ok: true, message: "Setting saved." };
    },
    "Couldn't save the setting.",
    ["/engineering/inbox/settings"],
  );
}

/** Book a site inspection from a lead (tentative until the engineer confirms). */
export async function bookInspectionAction(leadId: string, day: string, time: string): Promise<ActionResult> {
  const { user } = await requirePermission("ops.manage");
  return wrap(
    async () => {
      if (!isYmd(day) || !/^\d{2}:\d{2}$/.test(time)) throw new InboxError("Pick a date and time.");
      const lead = await db.lead.findUniqueOrThrow({ where: { id: id.parse(leadId) } });
      if (!lead.customerId) throw new InboxError("Link a customer first.");
      const at = new Date(`${day}T${time}:00+08:00`);
      const y = day.slice(0, 4);
      const n = await db.siteInspection.count({ where: { number: { startsWith: `INS-${y}-` } } });
      const insp = await db.siteInspection.create({
        data: { number: `INS-${y}-${String(n + 1).padStart(4, "0")}`, leadId: lead.id, customerId: lead.customerId, address: lead.projectAddress ?? "[CONFIRM address]", scheduledAt: at, engineerId: user.id, status: "SCHEDULED" },
      });
      await db.calendarEvent.create({
        data: { title: `Inspection: ${lead.name}`, description: lead.reference, start: at, end: new Date(at.getTime() + 2 * 3600_000), type: "INSPECTION", visibility: "ROLES", roleKeys: ["ENGINEERING", "ADMIN"], location: insp.address, sourceType: "SiteInspection", sourceId: insp.id, createdById: user.id, attendeeIds: [user.id] },
      });
      await audit({ actorId: user.id, action: "CREATE", entity: "SiteInspection", entityId: insp.id, after: insp });
      if (lead.status === "NEW") await setLeadStatus(lead.id, "CONTACTED", {}, user.id);
      return { ok: true, message: `Inspection ${insp.number} booked.` };
    },
    "Couldn't book the inspection.",
    ["/engineering/inbox", "/calendar"],
  );
}
