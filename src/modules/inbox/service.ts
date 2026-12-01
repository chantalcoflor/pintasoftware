import "server-only";

import { company } from "@/config/company";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { ChannelNotConfigured, ChannelSendError, sendCustomerEmail, sendMessenger, sendViber, sendWhatsApp } from "@/lib/integrations/channels/send";
import { notify, usersWithRoles } from "@/lib/notify";
import type { Prisma } from "@/generated/prisma/client";

import { addOfficeMinutes, isOfficeHours, messagingWindow, normalizeEmail, normalizePhPhone, pintaLeadReference, type OfficeHours } from "./rules";

export class InboxError extends Error {}

type Tx = Prisma.TransactionClient | typeof db;
type Channel = "EMAIL" | "WHATSAPP" | "MESSENGER" | "VIBER" | "WEBSITE_FORM" | "SMS" | "PHONE" | "INTERNAL_NOTE";

export const OFFICE: OfficeHours = { days: company.hours.days, start: company.hours.start, end: company.hours.end };

async function setting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.setting.findUnique({ where: { key } });
  return (row?.value as T | undefined) ?? fallback;
}

async function holidaySet() {
  const y = Number(toManilaYmd().slice(0, 4));
  const rows = await db.holiday.findMany({ where: { date: { gte: new Date(`${y}-01-01T00:00:00Z`), lte: new Date(`${y + 1}-12-31T00:00:00Z`) }, type: { in: ["REGULAR", "SPECIAL_NON_WORKING"] } } });
  return new Set(rows.map((h) => h.date.toISOString().slice(0, 10)));
}

// ── Customers ───────────────────────────────────────────────────────────────

export interface CustomerInfo {
  name?: string | null;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  type?: string | null;
  tin?: string | null;
  address?: string | null;
  provinceCode?: string | null;
  whatsappId?: string | null;
  messengerPsid?: string | null;
  viberUserId?: string | null;
}

const CUSTOMER_TYPES = ["HOMEOWNER", "CONTRACTOR", "COMPANY", "DEALER"] as const;

/** Match by channel id, then email, then normalized +63 phone; otherwise create. Fills in missing details. */
export async function upsertCustomer(info: CustomerInfo, tx: Tx = db) {
  const email = normalizeEmail(info.email);
  const phone = normalizePhPhone(info.phone ?? (info.whatsappId ? `+${info.whatsappId}` : null));
  const or: Prisma.CustomerWhereInput[] = [];
  if (info.whatsappId) or.push({ whatsappId: info.whatsappId });
  if (info.messengerPsid) or.push({ messengerPsid: info.messengerPsid });
  if (info.viberUserId) or.push({ viberUserId: info.viberUserId });
  if (email) or.push({ emails: { has: email } });
  if (phone) or.push({ phones: { has: phone } });
  const found = or.length ? await tx.customer.findFirst({ where: { OR: or, deletedAt: null, mergedIntoId: null }, orderBy: { createdAt: "asc" } }) : null;
  const type = CUSTOMER_TYPES.includes(info.type as never) ? (info.type as (typeof CUSTOMER_TYPES)[number]) : undefined;
  if (found) {
    return tx.customer.update({
      where: { id: found.id },
      data: {
        emails: email && !found.emails.includes(email) ? { push: email } : undefined,
        phones: phone && !found.phones.includes(phone) ? { push: phone } : undefined,
        company: found.company ?? info.company ?? undefined,
        tin: found.tin ?? info.tin ?? undefined,
        address: found.address ?? info.address ?? undefined,
        provinceCode: found.provinceCode ?? info.provinceCode ?? undefined,
        whatsappId: found.whatsappId ?? info.whatsappId ?? undefined,
        messengerPsid: found.messengerPsid ?? info.messengerPsid ?? undefined,
        viberUserId: found.viberUserId ?? info.viberUserId ?? undefined,
        name: found.name.startsWith("+") || found.name === "Unknown" ? (info.name ?? found.name) : found.name,
      },
    });
  }
  return tx.customer.create({
    data: {
      name: info.name?.trim() || phone || email || "Unknown",
      company: info.company ?? null,
      tin: info.tin ?? null,
      emails: email ? [email] : [],
      phones: phone ? [phone] : [],
      address: info.address ?? null,
      provinceCode: info.provinceCode ?? null,
      whatsappId: info.whatsappId ?? null,
      messengerPsid: info.messengerPsid ?? null,
      viberUserId: info.viberUserId ?? null,
      ...(type ? { type } : {}),
    },
  });
}

/** Merge a duplicate customer into another: move every link, keep contact details, mark merged. */
export async function mergeCustomers(fromId: string, intoId: string, actorId: string) {
  if (fromId === intoId) throw new InboxError("Pick a different customer.");
  await db.$transaction(
    async (tx) => {
      const [from, into] = await Promise.all([tx.customer.findUniqueOrThrow({ where: { id: fromId } }), tx.customer.findUniqueOrThrow({ where: { id: intoId } })]);
      for (const m of ["lead", "conversation", "websiteOrder", "quotation", "siteInspection", "jobOrder", "invoice", "contact", "deal"] as const) {
        await (tx[m] as unknown as { updateMany: (a: object) => Promise<unknown> }).updateMany({ where: { customerId: fromId }, data: { customerId: intoId } });
      }
      await tx.customer.update({
        where: { id: intoId },
        data: {
          emails: [...new Set([...into.emails, ...from.emails])],
          phones: [...new Set([...into.phones, ...from.phones])],
          tags: [...new Set([...into.tags, ...from.tags])],
          company: into.company ?? from.company,
          tin: into.tin ?? from.tin,
          address: into.address ?? from.address,
        },
      });
      await tx.customer.update({ where: { id: fromId }, data: { mergedIntoId: intoId, deletedAt: new Date(), whatsappId: null, messengerPsid: null, viberUserId: null } });
      if (from.whatsappId || from.messengerPsid || from.viberUserId)
        await tx.customer.update({ where: { id: intoId }, data: { whatsappId: into.whatsappId ?? from.whatsappId, messengerPsid: into.messengerPsid ?? from.messengerPsid, viberUserId: into.viberUserId ?? from.viberUserId } });
      await audit({ actorId, action: "UPDATE", entity: "Customer", entityId: intoId, before: { merged: from }, after: { mergedInto: intoId } }, tx);
    },
    { timeout: 30_000 },
  );
}

// ── Assignment ──────────────────────────────────────────────────────────────

/** Rules in order: lead type, province (PSGC prefix), then round-robin; default round-robin among Engineering. */
export async function pickAssignee(ctx: { leadType?: string | null; provinceCode?: string | null }) {
  const rules = await db.assignmentRule.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  const hit =
    rules.find((r) => r.kind === "LEAD_TYPE" && r.matchValue === ctx.leadType) ??
    rules.find((r) => r.kind === "PROVINCE" && ctx.provinceCode && r.matchValue && ctx.provinceCode.startsWith(r.matchValue)) ??
    rules.find((r) => r.kind === "ROUND_ROBIN");
  if (hit && hit.userIds.length) {
    const next = (hit.lastIndex + 1) % hit.userIds.length;
    await db.assignmentRule.update({ where: { id: hit.id }, data: { lastIndex: next } });
    return hit.userIds[next] ?? null;
  }
  const team = await usersWithRoles(["ENGINEERING"]);
  if (!team.length) return null;
  const counter = await setting<number>("inbox.roundRobin", -1);
  const next = (counter + 1) % team.length;
  await db.setting.upsert({ where: { key: "inbox.roundRobin" }, create: { key: "inbox.roundRobin", value: next }, update: { value: next } });
  return team.sort()[next] ?? null;
}

// ── Inbound ─────────────────────────────────────────────────────────────────

export interface InboundInput {
  channel: Channel;
  externalThreadId: string;
  externalId?: string | null;
  customer: CustomerInfo;
  body?: string | null;
  subject?: string | null;
  attachments?: Array<{ name?: string; url?: string; uploadId?: string; mimeType?: string; websiteUploadId?: string }>;
  at?: Date;
  leadId?: string | null;
  leadType?: string | null;
  /** Channel-born conversations get a Pinta lead when none exists */
  createLead?: boolean;
}

const SOURCE: Record<string, "WEBSITE" | "WHATSAPP" | "MESSENGER" | "VIBER" | "EMAIL" | "PHONE"> = {
  WEBSITE_FORM: "WEBSITE",
  WHATSAPP: "WHATSAPP",
  MESSENGER: "MESSENGER",
  VIBER: "VIBER",
  EMAIL: "EMAIL",
  PHONE: "PHONE",
};

async function nextLeadReference(tx: Tx) {
  const ymd = toManilaYmd();
  const prefix = `LD-${ymd.replace(/-/g, "")}-`;
  const n = await tx.lead.count({ where: { reference: { startsWith: prefix } } });
  return pintaLeadReference(ymd, n + 1);
}

/** Store an inbound message (idempotent on channel + externalId), opening or reopening its conversation. */
export async function ingestInbound(input: InboundInput) {
  const at = input.at ?? new Date();
  if (input.externalId) {
    const dupe = await db.message.findUnique({ where: { channel_externalId: { channel: input.channel, externalId: input.externalId } } });
    if (dupe) return { conversationId: dupe.conversationId, messageId: dupe.id, duplicate: true, isNew: false };
  }
  const customer = await upsertCustomer(input.customer);
  let conv = await db.conversation.findUnique({ where: { channel_externalThreadId: { channel: input.channel, externalThreadId: input.externalThreadId } } });
  const isNew = !conv;
  let createdLeadId: string | null = null;
  if (!conv) {
    let leadId = input.leadId ?? null;
    if (!leadId && input.createLead) {
      const lead = await db.lead.create({
        data: {
          reference: await nextLeadReference(db),
          type: "GENERAL",
          source: SOURCE[input.channel] ?? "PHONE",
          customerId: customer.id,
          name: customer.name,
          email: customer.emails[0] ?? null,
          phone: customer.phones[0] ?? null,
          message: input.body?.slice(0, 2000) ?? null,
          provinceCode: customer.provinceCode,
        },
      });
      leadId = lead.id;
      createdLeadId = lead.id;
    }
    const sla = await setting<number>("inbox.firstResponseMinutes", 60);
    const assignee = await pickAssignee({ leadType: input.leadType, provinceCode: customer.provinceCode });
    conv = await db.conversation.create({
      data: {
        channel: input.channel,
        externalThreadId: input.externalThreadId,
        customerId: customer.id,
        leadId,
        subject: input.subject ?? null,
        assignedToId: assignee,
        firstResponseDueAt: addOfficeMinutes(at, sla, OFFICE, await holidaySet()),
      },
    });
    const team = await usersWithRoles(["ENGINEERING"]);
    await notify(assignee ? [assignee] : team, {
      title: `New ${input.channel === "WEBSITE_FORM" ? "website inquiry" : `${input.channel.toLowerCase()} message`} from ${customer.name}`,
      body: (input.body ?? input.subject ?? "").slice(0, 140),
      href: `/engineering/inbox?c=${conv.id}`,
      kind: "INBOX",
    }).catch(() => 0);
  }
  const msg = await db.message.create({
    data: {
      conversationId: conv.id,
      direction: "IN",
      channel: input.channel,
      externalId: input.externalId ?? null,
      body: input.body ?? null,
      attachments: input.attachments?.length ? (input.attachments as object[]) : undefined,
      sentAt: at,
    },
  });
  await db.conversation.update({
    where: { id: conv.id },
    data: {
      lastInboundAt: at,
      lastMessageAt: at,
      unreadCount: { increment: 1 },
      ...(conv.status === "CLOSED" || conv.status === "SNOOZED" ? { status: "OPEN", snoozedUntil: null } : {}),
      ...(conv.customerId ? {} : { customerId: customer.id }),
    },
  });
  if (isNew) await maybeAutoAcknowledge(conv.id, at);
  if (createdLeadId) await (await import("@/modules/automations/engine")).fireAndForget("lead.created", createdLeadId);
  return { conversationId: conv.id, messageId: msg.id, duplicate: false, isNew };
}

/** Outside office hours, acknowledge a new conversation once with the office hours. */
async function maybeAutoAcknowledge(conversationId: string, at: Date) {
  if (!(await setting<boolean>("inbox.autoAcknowledge", true))) return;
  if (isOfficeHours(at, OFFICE, await holidaySet())) return;
  const conv = await db.conversation.findUniqueOrThrow({ where: { id: conversationId } });
  if (!["WHATSAPP", "MESSENGER", "VIBER", "EMAIL"].includes(conv.channel)) return;
  const text = `Thank you for contacting ${company.brandName}. Our office hours are ${company.hours.display}. We'll reply as soon as we're back.`;
  await sendReply(conversationId, { body: text, auto: true }, null).catch(() => undefined);
}

// ── Outbound ────────────────────────────────────────────────────────────────

export interface ReplyInput {
  body: string;
  internalNote?: boolean;
  template?: { name: string; language: string; params?: string[] } | null;
  close?: boolean;
  /** Automatic message (acknowledgement): doesn't count as the first response */
  auto?: boolean;
}

export async function sendReply(conversationId: string, input: ReplyInput, actorId: string | null) {
  const conv = await db.conversation.findUniqueOrThrow({ where: { id: conversationId }, include: { customer: true } });
  const text = input.body.trim();
  if (!text && !input.template) throw new InboxError("Write a message first.");
  const internal = input.internalNote || conv.channel === "PHONE" || conv.channel === "INTERNAL_NOTE";
  if (!internal && conv.channel === "WHATSAPP" && !input.template && !messagingWindow(conv.lastInboundAt).open) {
    throw new InboxError("The 24-hour WhatsApp window is closed. Pick an approved template.");
  }
  const now = new Date();
  const msg = await db.message.create({
    data: {
      conversationId,
      direction: "OUT",
      channel: conv.channel,
      isInternalNote: Boolean(internal),
      body: text || null,
      templateName: input.template?.name ?? null,
      sentById: actorId,
      sentAt: now,
    },
  });
  await db.conversation.update({
    where: { id: conversationId },
    data: {
      lastMessageAt: now,
      unreadCount: 0,
      ...(!internal && !input.auto && !conv.firstRespondedAt ? { firstRespondedAt: now } : {}),
      ...(input.close ? { status: "CLOSED" } : conv.status === "PENDING" ? {} : {}),
    },
  });
  if (!internal) {
    const row = await db.outbox.create({ data: { kind: "CHANNEL_SEND", payload: { messageId: msg.id, template: input.template ?? null }, refType: "Message", refId: msg.id } });
    await deliverChannelOutbox(row.id);
  }
  if (actorId) await audit({ actorId, action: "CREATE", entity: "Message", entityId: msg.id, after: { conversationId, internal, template: input.template?.name ?? null } });
  return msg;
}

const BACKOFF_MIN = [1, 5, 30, 120];

/** Deliver one queued channel message. Failures retry with backoff; 4xx are permanent. */
export async function deliverChannelOutbox(outboxId: string): Promise<boolean> {
  const row = await db.outbox.findUnique({ where: { id: outboxId } });
  if (!row || row.status === "SENT" || row.kind !== "CHANNEL_SEND") return false;
  const p = row.payload as { messageId: string; template?: { name: string; language: string; params?: string[] } | null };
  const msg = await db.message.findUnique({ where: { id: p.messageId }, include: { conversation: { include: { customer: true, messages: { where: { direction: "IN" }, orderBy: { sentAt: "desc" }, take: 1 } } } } });
  if (!msg) return false;
  const c = msg.conversation;
  const cust = c.customer;
  await db.outbox.update({ where: { id: row.id }, data: { status: "SENDING", attempts: { increment: 1 } } });
  try {
    let externalId = "";
    if (c.channel === "WHATSAPP") externalId = await sendWhatsApp({ to: cust?.whatsappId ?? cust?.phones[0] ?? c.externalThreadId, text: msg.body ?? "", template: p.template ?? undefined });
    else if (c.channel === "MESSENGER") externalId = await sendMessenger({ to: c.externalThreadId, text: msg.body ?? "" }, { humanAgent: !messagingWindow(c.lastInboundAt).open });
    else if (c.channel === "VIBER") externalId = await sendViber({ to: c.externalThreadId, text: msg.body ?? "" });
    else if (c.channel === "EMAIL" || c.channel === "WEBSITE_FORM") {
      const to = cust?.emails[0];
      if (!to) throw new ChannelSendError("This customer has no email address.", true);
      const lastIn = msg.conversation.messages[0]?.externalId ?? null;
      externalId = await sendCustomerEmail({
        to,
        subject: c.subject ? (c.subject.startsWith("Re:") ? c.subject : `Re: ${c.subject}`) : undefined,
        text: msg.body ?? "",
        inReplyTo: c.channel === "EMAIL" && lastIn ? `<${lastIn}>` : null,
        references: c.channel === "EMAIL" ? [`<${c.externalThreadId}>`] : [],
      });
    } else throw new ChannelSendError(`Can't send on ${c.channel}.`, true);
    await db.message.update({ where: { id: msg.id }, data: { externalId: externalId || null, error: null } });
    await db.outbox.update({ where: { id: row.id }, data: { status: "SENT", sentAt: new Date(), lastError: null } });
    return true;
  } catch (e) {
    const permanent = e instanceof ChannelNotConfigured || (e instanceof ChannelSendError && e.permanent) || row.attempts + 1 >= 5;
    const delay = BACKOFF_MIN[Math.min(row.attempts, BACKOFF_MIN.length - 1)]!;
    const message = e instanceof Error ? e.message.slice(0, 300) : String(e);
    await db.outbox.update({ where: { id: row.id }, data: { status: permanent ? "FAILED" : "PENDING", lastError: message, nextAttemptAt: new Date(Date.now() + delay * 60_000) } });
    await db.message.update({ where: { id: msg.id }, data: { error: permanent ? message : `Retrying: ${message}` } });
    return false;
  }
}

// ── Conversation controls ───────────────────────────────────────────────────

export async function assignConversation(conversationId: string, userId: string | null, actorId: string) {
  const before = await db.conversation.findUniqueOrThrow({ where: { id: conversationId } });
  await db.conversation.update({ where: { id: conversationId }, data: { assignedToId: userId } });
  await audit({ actorId, action: "UPDATE", entity: "Conversation", entityId: conversationId, before: { assignedToId: before.assignedToId }, after: { assignedToId: userId } });
  if (userId && userId !== actorId) await notify([userId], { title: "A conversation was assigned to you", href: `/engineering/inbox?c=${conversationId}`, kind: "INBOX" }).catch(() => 0);
}

export async function setConversationStatus(conversationId: string, status: "OPEN" | "PENDING" | "SNOOZED" | "CLOSED", actorId: string, snoozeUntil?: Date) {
  const before = await db.conversation.findUniqueOrThrow({ where: { id: conversationId } });
  await db.conversation.update({ where: { id: conversationId }, data: { status, snoozedUntil: status === "SNOOZED" ? (snoozeUntil ?? new Date(Date.now() + 24 * 3600_000)) : null } });
  await audit({ actorId, action: "UPDATE", entity: "Conversation", entityId: conversationId, before: { status: before.status }, after: { status } });
}

export async function markRead(conversationId: string) {
  await db.conversation.update({ where: { id: conversationId }, data: { unreadCount: 0 } });
}

/** Phone or walk-in: log the call as a PHONE conversation (internal, no outbound send). */
export async function logCall(input: { name: string; phone?: string | null; email?: string | null; notes: string; walkIn?: boolean }, actorId: string) {
  const customer = await upsertCustomer({ name: input.name, phone: input.phone, email: input.email });
  const r = await ingestInbound({
    channel: "PHONE",
    externalThreadId: `call-${customer.id}-${Date.now()}`,
    customer: { name: customer.name, phone: input.phone, email: input.email },
    body: `${input.walkIn ? "Walk-in" : "Phone call"}: ${input.notes}`,
    createLead: true,
  });
  await db.conversation.update({ where: { id: r.conversationId }, data: { assignedToId: actorId, firstRespondedAt: new Date(), unreadCount: 0 } });
  if (input.walkIn) await db.lead.updateMany({ where: { conversations: { some: { id: r.conversationId } } }, data: { source: "WALK_IN" } });
  await audit({ actorId, action: "CREATE", entity: "Conversation", entityId: r.conversationId, after: { channel: "PHONE", customer: customer.id } });
  return r.conversationId;
}

// ── SLA escalation ──────────────────────────────────────────────────────────

/** First responses past due: flag once and tell the Engineering lead(s). */
export async function escalateOverdue(now = new Date()) {
  const overdue = await db.conversation.findMany({
    where: { firstRespondedAt: null, firstResponseDueAt: { lt: now }, status: { in: ["OPEN", "PENDING"] }, NOT: { tags: { has: "sla-escalated" } } },
    include: { customer: { select: { name: true } } },
    take: 50,
  });
  if (!overdue.length) return 0;
  const leadIds = await db.setting.findUnique({ where: { key: "inbox.escalateTo" } });
  const to = (leadIds?.value as string[] | undefined) ?? (await usersWithRoles(["ENGINEERING"]));
  for (const c of overdue) {
    await db.conversation.update({ where: { id: c.id }, data: { tags: { push: "sla-escalated" }, priority: "HIGH" } });
    await notify(to, { title: `First response overdue: ${c.customer?.name ?? "customer"}`, href: `/engineering/inbox?c=${c.id}`, kind: "INBOX" }).catch(() => 0);
  }
  return overdue.length;
}

/** Retry queued sends that are due (cron). */
export async function flushChannelOutbox() {
  const due = await db.outbox.findMany({ where: { kind: "CHANNEL_SEND", status: "PENDING", nextAttemptAt: { lte: new Date() } }, take: 50 });
  let sent = 0;
  for (const r of due) if (await deliverChannelOutbox(r.id)) sent++;
  return { due: due.length, sent };
}

/** Wake snoozed conversations whose time is up. */
export async function wakeSnoozed() {
  const r = await db.conversation.updateMany({ where: { status: "SNOOZED", snoozedUntil: { lte: new Date() } }, data: { status: "OPEN", snoozedUntil: null } });
  return r.count;
}
