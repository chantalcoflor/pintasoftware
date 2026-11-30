import "server-only";

import { db } from "@/lib/db";
import { channelConfigured } from "@/lib/integrations/channels/send";
import type { Prisma } from "@/generated/prisma/client";

import { messagingWindow } from "./rules";

export const FILTERS = [
  ["unassigned", "Unassigned"],
  ["mine", "Mine"],
  ["open", "All open"],
  ["snoozed", "Snoozed"],
  ["closed", "Closed"],
] as const;

export const CHANNEL_LABEL: Record<string, string> = {
  WEBSITE_FORM: "Website",
  EMAIL: "Email",
  WHATSAPP: "WhatsApp",
  MESSENGER: "Messenger",
  VIBER: "Viber",
  PHONE: "Phone",
  SMS: "SMS",
  INTERNAL_NOTE: "Note",
};

export async function listConversations(userId: string, f: { filter?: string; channel?: string; leadType?: string; q?: string }) {
  const where: Prisma.ConversationWhereInput = {};
  const filter = f.filter ?? "open";
  if (filter === "unassigned") Object.assign(where, { assignedToId: null, status: { in: ["OPEN", "PENDING"] } });
  else if (filter === "mine") Object.assign(where, { assignedToId: userId, status: { in: ["OPEN", "PENDING"] } });
  else if (filter === "snoozed") where.status = "SNOOZED";
  else if (filter === "closed") where.status = "CLOSED";
  else where.status = { in: ["OPEN", "PENDING"] };
  if (f.channel && CHANNEL_LABEL[f.channel]) where.channel = f.channel as never;
  if (f.leadType) where.lead = { type: f.leadType as never };
  if (f.q?.trim()) {
    const q = f.q.trim();
    where.OR = [
      { subject: { contains: q, mode: "insensitive" } },
      { customer: { name: { contains: q, mode: "insensitive" } } },
      { customer: { phones: { has: q } } },
      { customer: { emails: { has: q.toLowerCase() } } },
      { lead: { reference: { contains: q, mode: "insensitive" } } },
      { messages: { some: { body: { contains: q, mode: "insensitive" } } } },
    ];
  }
  const rows = await db.conversation.findMany({
    where,
    orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: 100,
    include: {
      customer: { select: { name: true } },
      lead: { select: { reference: true, type: true } },
      assignedTo: { select: { name: true } },
      messages: { orderBy: { sentAt: "desc" }, take: 1, select: { body: true, direction: true, isInternalNote: true } },
    },
  });
  const now = new Date();
  return rows.map((c) => ({
    id: c.id,
    channel: c.channel,
    name: c.customer?.name ?? "Unknown",
    subject: c.subject,
    reference: c.lead?.reference ?? null,
    leadType: c.lead?.type ?? null,
    assignee: c.assignedTo?.name ?? null,
    unread: c.unreadCount,
    status: c.status,
    lastAt: c.lastMessageAt ?? c.createdAt,
    preview: c.messages[0] ? `${c.messages[0].direction === "OUT" ? (c.messages[0].isInternalNote ? "Note: " : "You: ") : ""}${c.messages[0].body ?? ""}`.slice(0, 90) : "",
    overdue: !c.firstRespondedAt && c.firstResponseDueAt !== null && c.firstResponseDueAt < now && c.status !== "CLOSED",
    dueAt: c.firstRespondedAt ? null : c.firstResponseDueAt,
  }));
}

export async function counts(userId: string) {
  const [unassigned, mine, open] = await Promise.all([
    db.conversation.count({ where: { assignedToId: null, status: { in: ["OPEN", "PENDING"] } } }),
    db.conversation.count({ where: { assignedToId: userId, status: { in: ["OPEN", "PENDING"] } } }),
    db.conversation.count({ where: { status: { in: ["OPEN", "PENDING"] } } }),
  ]);
  return { unassigned, mine, open };
}

export async function getThread(conversationId: string, viewerId: string) {
  const c = await db.conversation.findUnique({
    where: { id: conversationId },
    include: {
      assignedTo: { select: { id: true, name: true } },
      lead: true,
      customer: {
        include: {
          leads: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, reference: true, type: true, status: true, createdAt: true } },
          websiteOrders: { orderBy: { placedAt: "desc" }, take: 10, select: { orderNumber: true, status: true, totalCentavos: true, placedAt: true } },
          quotations: { orderBy: { createdAt: "desc" }, take: 5, select: { id: true, number: true, status: true } },
          inspections: { orderBy: { createdAt: "desc" }, take: 5, select: { id: true, number: true, status: true, scheduledAt: true } },
          jobOrders: { orderBy: { createdAt: "desc" }, take: 5, select: { id: true, number: true, status: true } },
          conversations: { orderBy: { lastMessageAt: "desc" }, take: 10, select: { id: true, channel: true } },
        },
      },
      messages: { orderBy: { sentAt: "asc" }, include: { sentBy: { select: { name: true } } } },
    },
  });
  if (!c) return null;
  const typingRow = await db.setting.findUnique({ where: { key: `inbox.typing.${c.id}` } });
  const typing = typingRow?.value as { userId: string; name: string; at: number } | undefined;
  const window = messagingWindow(c.lastInboundAt);
  return {
    c,
    window,
    canReply: c.channel === "PHONE" ? false : channelConfigured(c.channel),
    typingBy: typing && typing.userId !== viewerId && Date.now() - typing.at < 15_000 ? typing.name : null,
  };
}

export async function agents() {
  return db.user.findMany({
    where: { isActive: true, role: { permissions: { some: { permission: { key: "inbox.reply" } } } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}
