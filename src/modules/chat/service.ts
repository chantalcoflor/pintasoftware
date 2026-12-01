import "server-only";

import { company } from "@/config/company";
import { audit } from "@/lib/audit";
import { can } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { notify } from "@/lib/notify";

import { canEdit, dmKey, isMuted, isShareType, MAX_MESSAGE_LENGTH, mentionsEveryone, parseMentions, preview, REACTIONS, retentionCutoff, type ShareType } from "./logic";

export class ChatError extends Error {}

const ACTIVE_USER = { isActive: true } as const;

// ── Channels ────────────────────────────────────────────────────────────────

/**
 * The company channel (everyone) and one channel per department (its employees) always exist,
 * and their members follow HR: new hires join, separated people leave. Cheap enough to run on
 * every visit to Messages and from the daily job.
 */
export async function syncChannels() {
  const users = await db.user.findMany({ where: ACTIVE_USER, select: { id: true, employee: { select: { departmentId: true } } } });
  let companyChat = await db.chat.findFirst({ where: { kind: "COMPANY" } });
  companyChat ??= await db.chat.create({ data: { kind: "COMPANY", name: `${company.brandName} (everyone)`, description: "Company-wide news and questions" } });
  await syncMembers(companyChat.id, users.map((u) => u.id));
  const depts = await db.department.findMany({ where: { isActive: true } });
  for (const d of depts) {
    const chat = (await db.chat.findUnique({ where: { departmentId: d.id } })) ?? (await db.chat.create({ data: { kind: "DEPARTMENT", name: d.name, departmentId: d.id, description: `${d.name} department` } }));
    await syncMembers(chat.id, users.filter((u) => u.employee?.departmentId === d.id).map((u) => u.id));
  }
}

async function syncMembers(chatId: string, userIds: string[]) {
  const current = await db.chatMember.findMany({ where: { chatId }, select: { userId: true } });
  const have = new Set(current.map((m) => m.userId));
  const want = new Set(userIds);
  const add = userIds.filter((id) => !have.has(id));
  const remove = [...have].filter((id) => !want.has(id));
  if (add.length) await db.chatMember.createMany({ data: add.map((userId) => ({ chatId, userId, lastReadAt: new Date() })), skipDuplicates: true });
  if (remove.length) await db.chatMember.deleteMany({ where: { chatId, userId: { in: remove } } });
}

// ── Reading ─────────────────────────────────────────────────────────────────

async function membership(chatId: string, userId: string) {
  const m = await db.chatMember.findUnique({ where: { chatId_userId: { chatId, userId } }, include: { chat: true } });
  if (!m || m.chat.archivedAt) throw new ChatError("You're not in that conversation.");
  return m;
}

const displayName = (u: { name: string | null; email: string }) => u.name ?? u.email;

/** My conversations, newest first, with the last message, unread count and mute state. */
export async function listChats(userId: string) {
  const mine = await db.chatMember.findMany({
    where: { userId, chat: { archivedAt: null } },
    include: {
      chat: {
        include: {
          members: { include: { user: { select: { id: true, name: true, email: true, isActive: true } } } },
          messages: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 1, include: { sender: { select: { name: true, email: true } } } },
        },
      },
    },
  });
  const rows = await Promise.all(
    mine.map(async (m) => {
      const c = m.chat;
      const other = c.kind === "DM" ? c.members.find((x) => x.userId !== userId)?.user : null;
      const unread = await db.chatMessage.count({ where: { chatId: c.id, deletedAt: null, senderId: { not: userId }, ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}) } });
      const last = c.messages[0];
      return {
        id: c.id,
        kind: c.kind,
        name: c.kind === "DM" ? (other ? displayName(other) : "Former colleague") : (c.name ?? "Group"),
        lastAt: c.lastMessageAt ?? c.createdAt,
        lastText: last ? `${last.senderId === userId ? "You" : last.sender ? displayName(last.sender).split(" ")[0] : "Someone"}: ${last.shared && !last.body ? "shared a record" : preview(last.body || "sent a file", 60)}` : "",
        unread,
        muted: isMuted(m.mutedUntil),
        members: c.members.length,
      };
    }),
  );
  return rows.sort((a, b) => +b.lastAt - +a.lastAt);
}

export async function totalUnread(userId: string) {
  const mine = await db.chatMember.findMany({ where: { userId, chat: { archivedAt: null } }, select: { chatId: true, lastReadAt: true, mutedUntil: true } });
  let n = 0;
  for (const m of mine) {
    if (isMuted(m.mutedUntil)) continue;
    n += await db.chatMessage.count({ where: { chatId: m.chatId, deletedAt: null, senderId: { not: userId }, ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}) } });
  }
  return n;
}

export async function openChat(chatId: string, userId: string, opts: { before?: string; take?: number } = {}) {
  const me = await membership(chatId, userId);
  const take = Math.min(opts.take ?? 50, 100);
  const before = opts.before ? await db.chatMessage.findUnique({ where: { id: opts.before }, select: { createdAt: true } }) : null;
  const [messages, members, pinned] = await Promise.all([
    db.chatMessage.findMany({
      where: { chatId, ...(before ? { createdAt: { lt: before.createdAt } } : {}) },
      orderBy: { createdAt: "desc" },
      take,
      include: { sender: { select: { id: true, name: true, email: true } }, replyTo: { select: { id: true, body: true, deletedAt: true, sender: { select: { name: true, email: true } } } }, reactions: true },
    }),
    db.chatMember.findMany({ where: { chatId }, include: { user: { select: { id: true, name: true, email: true, username: true, isActive: true } } } }),
    db.chatMessage.findMany({ where: { chatId, pinnedAt: { not: null }, deletedAt: null }, orderBy: { pinnedAt: "desc" }, take: 10, select: { id: true, body: true, sender: { select: { name: true, email: true } } } }),
  ]);
  return { chat: me.chat, me, messages: messages.reverse(), members, pinned, hasMore: messages.length === take };
}

/** Messages after a given one (for polling while the chat is open). */
export async function newerMessages(chatId: string, userId: string, afterIso: string | null) {
  await membership(chatId, userId);
  const after = afterIso ? new Date(afterIso) : new Date(0);
  return db.chatMessage.findMany({
    where: { chatId, OR: [{ createdAt: { gt: after } }, { updatedAt: { gt: after } }] },
    orderBy: { createdAt: "asc" },
    take: 100,
    include: { sender: { select: { id: true, name: true, email: true } }, replyTo: { select: { id: true, body: true, deletedAt: true, sender: { select: { name: true, email: true } } } }, reactions: true },
  });
}

export async function markRead(chatId: string, userId: string) {
  await membership(chatId, userId);
  await db.chatMember.update({ where: { chatId_userId: { chatId, userId } }, data: { lastReadAt: new Date() } });
}

/** Messages in my conversations containing the text. */
export async function searchMessages(userId: string, q: string) {
  const text = q.trim();
  if (text.length < 2) return [];
  return db.chatMessage.findMany({
    where: { deletedAt: null, body: { contains: text, mode: "insensitive" }, chat: { archivedAt: null, members: { some: { userId } } } },
    orderBy: { createdAt: "desc" },
    take: 40,
    select: { id: true, chatId: true, body: true, createdAt: true, sender: { select: { name: true, email: true } }, chat: { select: { kind: true, name: true } } },
  });
}

// ── Starting conversations ──────────────────────────────────────────────────

export async function startDm(userId: string, otherId: string) {
  if (userId === otherId) throw new ChatError("Pick someone else.");
  const other = await db.user.findUnique({ where: { id: otherId }, select: { isActive: true } });
  if (!other?.isActive) throw new ChatError("That person isn't in Pinta any more.");
  const key = dmKey(userId, otherId);
  const existing = await db.chat.findUnique({ where: { dmKey: key } });
  if (existing) return existing;
  return db.chat.create({ data: { kind: "DM", dmKey: key, createdById: userId, members: { create: [{ userId, role: "MEMBER" }, { userId: otherId, role: "MEMBER" }] } } });
}

export async function createGroup(userId: string, name: string, memberIds: string[]) {
  const ids = [...new Set([userId, ...memberIds])];
  const active = await db.user.count({ where: { id: { in: ids }, isActive: true } });
  if (active !== ids.length) throw new ChatError("Someone you picked isn't in Pinta any more.");
  if (ids.length < 2) throw new ChatError("Add at least one person.");
  const chat = await db.chat.create({ data: { kind: "GROUP", name: name.trim().slice(0, 80), createdById: userId, members: { create: ids.map((id) => ({ userId: id, role: id === userId ? "OWNER" : "MEMBER" })) } } });
  await audit({ actorId: userId, action: "CREATE", entity: "Chat", entityId: chat.id, after: { kind: "GROUP", members: ids.length } });
  await notify(ids.filter((id) => id !== userId), { kind: "chat.message", title: `You were added to “${chat.name}”`, href: `/chat?c=${chat.id}` });
  return chat;
}

/** Groups only: the owner adds or removes people, renames; anyone can leave. */
export async function manageGroup(userId: string, chatId: string, change: { add?: string[]; remove?: string[]; rename?: string; leave?: boolean }) {
  const me = await membership(chatId, userId);
  if (me.chat.kind !== "GROUP") throw new ChatError("Only group chats can be changed; department and company channels follow HR.");
  if (change.leave) {
    await db.chatMember.delete({ where: { chatId_userId: { chatId, userId } } });
    const left = await db.chatMember.findMany({ where: { chatId }, orderBy: { joinedAt: "asc" } });
    if (!left.length) await db.chat.update({ where: { id: chatId }, data: { archivedAt: new Date() } });
    else if (me.role === "OWNER" && !left.some((m) => m.role === "OWNER")) await db.chatMember.update({ where: { chatId_userId: { chatId, userId: left[0]!.userId } }, data: { role: "OWNER" } });
    await systemMessage(chatId, `${await nameOf(userId)} left the group.`);
    return;
  }
  if (me.role !== "OWNER") throw new ChatError("Only the group's owner can change it.");
  if (change.rename?.trim()) {
    await db.chat.update({ where: { id: chatId }, data: { name: change.rename.trim().slice(0, 80) } });
    await systemMessage(chatId, `${await nameOf(userId)} renamed the group to “${change.rename.trim().slice(0, 80)}”.`);
  }
  if (change.add?.length) {
    const ok = await db.user.findMany({ where: { id: { in: change.add }, isActive: true }, select: { id: true, name: true, email: true } });
    await db.chatMember.createMany({ data: ok.map((u) => ({ chatId, userId: u.id })), skipDuplicates: true });
    if (ok.length) await systemMessage(chatId, `${await nameOf(userId)} added ${ok.map(displayName).join(", ")}.`);
  }
  if (change.remove?.length) {
    const gone = change.remove.filter((id) => id !== userId);
    await db.chatMember.deleteMany({ where: { chatId, userId: { in: gone } } });
    if (gone.length) await systemMessage(chatId, `${await nameOf(userId)} removed ${(await db.user.findMany({ where: { id: { in: gone } }, select: { name: true, email: true } })).map(displayName).join(", ")}.`);
  }
  await audit({ actorId: userId, action: "UPDATE", entity: "Chat", entityId: chatId, after: { add: change.add?.length ?? 0, remove: change.remove?.length ?? 0, rename: Boolean(change.rename) } });
}

async function nameOf(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
  return u ? displayName(u) : "Someone";
}

/** A line from Pinta itself (joins, renames): no sender. */
async function systemMessage(chatId: string, body: string) {
  await db.chatMessage.create({ data: { chatId, senderId: null, body } });
  await db.chat.update({ where: { id: chatId }, data: { lastMessageAt: new Date() } });
}

// ── Sending ─────────────────────────────────────────────────────────────────

export interface SendInput {
  body: string;
  replyToId?: string | null;
  attachments?: Array<{ uploadId: string; name: string; mimeType: string }>;
  shared?: { type: string; id: string } | null;
}

/** Label for a record the sender may see; refuses records they can't open. */
export async function describeRecord(user: SessionUser, type: string, id: string): Promise<{ type: ShareType; id: string; label: string }> {
  if (!isShareType(type)) throw new ChatError("That kind of record can't be shared.");
  const deny = () => {
    throw new ChatError("You can only share records you can open.");
  };
  switch (type) {
    case "JobOrder": {
      const j = await db.jobOrder.findUnique({ where: { id }, select: { number: true, title: true, crew: { select: { employeeId: true } } } });
      if (!j || !(can(user, "ops.view") || j.crew.some((c) => c.employeeId === user.employeeId))) deny();
      return { type, id, label: `${j!.number} · ${j!.title}` };
    }
    case "Quotation": {
      const q = await db.quotation.findUnique({ where: { id }, select: { number: true, customer: { select: { name: true } } } });
      if (!q || !can(user, "crm.view")) deny();
      return { type, id, label: `${q!.number} · ${q!.customer.name}` };
    }
    case "SiteInspection": {
      const i = await db.siteInspection.findUnique({ where: { id }, select: { number: true, address: true } });
      if (!i || !(can(user, "ops.view") || can(user, "crm.view"))) deny();
      return { type, id, label: `${i!.number} · ${i!.address ?? ""}` };
    }
    case "LeaveRequest": {
      const l = await db.leaveRequest.findUnique({ where: { id }, select: { employeeId: true, startDate: true, leaveType: { select: { name: true } }, employee: { select: { firstName: true, lastName: true } } } });
      if (!l || !(l.employeeId === user.employeeId || can(user, "leave.approve") || can(user, "leave.approveCrew"))) deny();
      return { type, id, label: `${l!.leaveType.name} · ${l!.employee.firstName} ${l!.employee.lastName} · ${l!.startDate.toISOString().slice(0, 10)}` };
    }
    case "Lead": {
      const l = await db.lead.findUnique({ where: { id }, select: { reference: true, name: true } });
      if (!l || !can(user, "crm.view")) deny();
      return { type, id, label: `${l!.reference} · ${l!.name}` };
    }
    case "Announcement": {
      const a = await db.announcement.findUnique({ where: { id }, select: { title: true } });
      if (!a) deny();
      return { type, id, label: a!.title };
    }
  }
}

export async function sendMessage(user: SessionUser, chatId: string, input: SendInput) {
  const me = await membership(chatId, user.id);
  const body = input.body.trim();
  if (!body && !input.attachments?.length && !input.shared) throw new ChatError("Write a message first.");
  if (body.length > MAX_MESSAGE_LENGTH) throw new ChatError(`Messages can be up to ${MAX_MESSAGE_LENGTH} characters.`);
  if (input.replyToId) {
    const r = await db.chatMessage.findUnique({ where: { id: input.replyToId }, select: { chatId: true } });
    if (r?.chatId !== chatId) throw new ChatError("You can only reply to a message in this chat.");
  }
  const shared = input.shared ? await describeRecord(user, input.shared.type, input.shared.id) : null;
  if (input.attachments?.length) {
    const ups = await db.upload.findMany({ where: { id: { in: input.attachments.map((a) => a.uploadId) }, ownerId: user.id, storageKey: { startsWith: `chat/${chatId}/` } }, select: { id: true } });
    if (ups.length !== input.attachments.length) throw new ChatError("Attach files to this chat before sending.");
  }
  const members = await db.chatMember.findMany({ where: { chatId }, include: { user: { select: { id: true, username: true, isActive: true } } } });
  const byUsername = new Map(members.map((m) => [m.user.username.toLowerCase(), m.userId]));
  const mentioned = parseMentions(body).map((u) => byUsername.get(u)).filter((id): id is string => Boolean(id) && id !== user.id);
  const msg = await db.chatMessage.create({
    data: { chatId, senderId: user.id, body, replyToId: input.replyToId ?? null, attachments: (input.attachments ?? undefined) as never, shared: (shared ?? undefined) as never, mentions: mentioned },
  });
  const now = new Date();
  await db.chat.update({ where: { id: chatId }, data: { lastMessageAt: now } });
  await db.chatMember.update({ where: { chatId_userId: { chatId, userId: user.id } }, data: { lastReadAt: now } });

  // Who hears about it: DMs always (unless muted); mentions always; @everyone in groups and channels
  const others = members.filter((m) => m.userId !== user.id && m.user.isActive);
  const everyone = me.chat.kind !== "DM" && mentionsEveryone(body);
  const notifyIds = others
    .filter((m) => mentioned.includes(m.userId) || ((me.chat.kind === "DM" || everyone) && !isMuted(m.mutedUntil)))
    .map((m) => m.userId);
  if (notifyIds.length) {
    const where = me.chat.kind === "DM" ? "" : ` in ${me.chat.name ?? "a group"}`;
    await notify(notifyIds, { kind: "chat.message", title: `${user.name ?? "Someone"}${mentioned.length && me.chat.kind !== "DM" ? " mentioned you" : ""}${where}`, body: preview(body || (shared ? `Shared ${shared.label}` : "Sent a file"), 140), href: `/chat?c=${chatId}` });
  }
  return msg;
}

export async function editMessage(userId: string, messageId: string, body: string) {
  const m = await db.chatMessage.findUnique({ where: { id: messageId } });
  if (!m || !canEdit(m, userId)) throw new ChatError("You can edit your own messages for 24 hours.");
  await membership(m.chatId, userId);
  const text = body.trim();
  if (!text || text.length > MAX_MESSAGE_LENGTH) throw new ChatError("Write the new text.");
  return db.chatMessage.update({ where: { id: messageId }, data: { body: text, editedAt: new Date() } });
}

/** Your own messages (24 hours); the text and files are removed, a note stays. */
export async function deleteMessage(userId: string, messageId: string) {
  const m = await db.chatMessage.findUnique({ where: { id: messageId } });
  if (!m || !canEdit(m, userId)) throw new ChatError("You can delete your own messages for 24 hours.");
  await db.chatMessage.update({ where: { id: messageId }, data: { body: "", attachments: undefined, shared: undefined, deletedAt: new Date(), pinnedAt: null } });
  await audit({ actorId: userId, action: "DELETE", entity: "ChatMessage", entityId: messageId });
}

export async function toggleReaction(userId: string, messageId: string, emoji: string) {
  if (!(REACTIONS as readonly string[]).includes(emoji)) throw new ChatError("Pick one of the reactions.");
  const m = await db.chatMessage.findUnique({ where: { id: messageId }, select: { chatId: true, deletedAt: true } });
  if (!m || m.deletedAt) throw new ChatError("Message not found.");
  await membership(m.chatId, userId);
  const key = { messageId_userId_emoji: { messageId, userId, emoji } };
  if (await db.chatReaction.findUnique({ where: key })) await db.chatReaction.delete({ where: key });
  else await db.chatReaction.create({ data: { messageId, userId, emoji } });
  // Bump the message so everyone's next poll picks up the new reaction counts
  await db.chatMessage.update({ where: { id: messageId }, data: { updatedAt: new Date() } });
}

export async function togglePin(userId: string, messageId: string) {
  const m = await db.chatMessage.findUnique({ where: { id: messageId } });
  if (!m || m.deletedAt) throw new ChatError("Message not found.");
  await membership(m.chatId, userId);
  await db.chatMessage.update({ where: { id: messageId }, data: m.pinnedAt ? { pinnedAt: null, pinnedById: null } : { pinnedAt: new Date(), pinnedById: userId } });
  return !m.pinnedAt;
}

export async function setMute(userId: string, chatId: string, hours: number | null) {
  await membership(chatId, userId);
  const until = hours === null ? null : hours === 0 ? new Date("2999-12-31T00:00:00Z") : new Date(Date.now() + hours * 3_600_000);
  await db.chatMember.update({ where: { chatId_userId: { chatId, userId } }, data: { mutedUntil: until } });
}

// ── Retention (RA 10173) ────────────────────────────────────────────────────

/** Deletes messages older than IT's retention setting (0 = keep). Pinned messages too: retention wins. */
export async function purgeOldMessages() {
  const s = await db.setting.findUnique({ where: { key: "messaging.retentionDays" } });
  const cutoff = retentionCutoff(Number(s?.value ?? 0) || 0);
  if (!cutoff) return 0;
  const r = await db.chatMessage.deleteMany({ where: { createdAt: { lt: cutoff } } });
  if (r.count) await audit({ action: "DELETE", entity: "ChatMessage", entityId: "retention", after: { count: r.count, before: cutoff.toISOString() } });
  return r.count;
}

/** The chats a user can share into (for "Share in chat" on record pages). */
export async function chatsForShare(userId: string) {
  const rows = await db.chatMember.findMany({
    where: { userId, chat: { archivedAt: null } },
    include: { chat: { select: { id: true, kind: true, name: true, lastMessageAt: true, members: { select: { user: { select: { id: true, name: true, email: true } } } } } } },
  });
  return rows
    .map((r) => ({ id: r.chat.id, at: r.chat.lastMessageAt?.getTime() ?? 0, name: r.chat.kind === "DM" ? displayName(r.chat.members.find((m) => m.user.id !== userId)?.user ?? { name: "Direct message", email: "" }) : (r.chat.name ?? "Group") }))
    .sort((a, b) => b.at - a.at)
    .map(({ id, name }) => ({ id, name }));
}
