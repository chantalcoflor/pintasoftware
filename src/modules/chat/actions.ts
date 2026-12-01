"use server";

import { z } from "zod";

import { requirePermission } from "@/lib/auth/permissions";
import { saveUpload, UploadError } from "@/lib/uploads";

import * as chat from "./service";

export interface ChatResult<T = void> {
  ok: boolean;
  error?: string;
  data?: T;
}

const id = z.string().min(5).max(40);

async function wrap<T>(fn: () => Promise<T>): Promise<ChatResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof chat.ChatError || e instanceof UploadError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Check the input." };
    throw e;
  }
}

/** Serializable message for the browser. */
function toView(m: Awaited<ReturnType<typeof chat.newerMessages>>[number], meId: string) {
  return {
    id: m.id,
    body: m.body,
    senderId: m.senderId,
    senderName: m.sender ? (m.sender.name ?? m.sender.email) : null,
    mine: m.senderId === meId,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
    editedAt: m.editedAt?.toISOString() ?? null,
    deletedAt: m.deletedAt?.toISOString() ?? null,
    pinnedAt: m.pinnedAt?.toISOString() ?? null,
    mentions: m.mentions,
    attachments: (m.attachments as Array<{ uploadId: string; name: string; mimeType: string }> | null) ?? [],
    shared: (m.shared as { type: string; id: string; label: string } | null) ?? null,
    replyTo: m.replyTo ? { id: m.replyTo.id, body: m.replyTo.deletedAt ? "(deleted)" : m.replyTo.body, senderName: m.replyTo.sender ? (m.replyTo.sender.name ?? m.replyTo.sender.email) : "Pinta" } : null,
    reactions: Object.entries(
      m.reactions.reduce<Record<string, string[]>>((acc, r) => {
        (acc[r.emoji] ??= []).push(r.userId);
        return acc;
      }, {}),
    ).map(([emoji, users]) => ({ emoji, count: users.length, mine: users.includes(meId) })),
  };
}
export type MessageView = ReturnType<typeof toView>;

export async function pollAction(chatId: string, after: string | null): Promise<ChatResult<{ messages: MessageView[]; seen: Array<{ userId: string; name: string; lastReadAt: string | null }> }>> {
  const { user } = await requirePermission("chat.use");
  return wrap(async () => {
    const msgs = await chat.newerMessages(id.parse(chatId), user.id, after);
    if (msgs.some((m) => m.senderId !== user.id)) await chat.markRead(chatId, user.id);
    const { members } = await chat.openChat(chatId, user.id, { take: 1 });
    return { messages: msgs.map((m) => toView(m, user.id)), seen: members.map((m) => ({ userId: m.userId, name: m.user.name ?? m.user.email, lastReadAt: m.lastReadAt?.toISOString() ?? null })) };
  });
}

export async function olderAction(chatId: string, beforeId: string): Promise<ChatResult<{ messages: MessageView[]; hasMore: boolean }>> {
  const { user } = await requirePermission("chat.use");
  return wrap(async () => {
    const r = await chat.openChat(id.parse(chatId), user.id, { before: id.parse(beforeId) });
    return { messages: r.messages.map((m) => toView(m, user.id)), hasMore: r.hasMore };
  });
}

export async function sendAction(chatId: string, input: { body: string; replyToId?: string | null; attachments?: Array<{ uploadId: string; name: string; mimeType: string }>; shared?: { type: string; id: string } | null }): Promise<ChatResult<{ id: string }>> {
  const { user } = await requirePermission("chat.use");
  return wrap(async () => ({ id: (await chat.sendMessage(user, id.parse(chatId), input)).id }));
}

export async function uploadAction(chatId: string, fd: FormData): Promise<ChatResult<{ uploadId: string; name: string; mimeType: string }>> {
  const { user } = await requirePermission("chat.use");
  return wrap(async () => {
    await chat.openChat(id.parse(chatId), user.id, { take: 1 });
    const f = fd.get("file");
    if (!(f instanceof File)) throw new chat.ChatError("Choose a file.");
    const up = await saveUpload(f, { ownerId: user.id, folder: `chat/${chatId}`, sensitivity: "CONFIDENTIAL" });
    return { uploadId: up.id, name: up.originalName, mimeType: up.mime };
  });
}

export async function editAction(messageId: string, body: string): Promise<ChatResult> {
  const { user } = await requirePermission("chat.use");
  return wrap(async () => void (await chat.editMessage(user.id, id.parse(messageId), body)));
}

export async function deleteAction(messageId: string): Promise<ChatResult> {
  const { user } = await requirePermission("chat.use");
  return wrap(() => chat.deleteMessage(user.id, id.parse(messageId)));
}

export async function reactAction(messageId: string, emoji: string): Promise<ChatResult> {
  const { user } = await requirePermission("chat.use");
  return wrap(() => chat.toggleReaction(user.id, id.parse(messageId), emoji));
}

export async function pinAction(messageId: string): Promise<ChatResult<boolean>> {
  const { user } = await requirePermission("chat.use");
  return wrap(() => chat.togglePin(user.id, id.parse(messageId)));
}

export async function muteAction(chatId: string, hours: number | null): Promise<ChatResult> {
  const { user } = await requirePermission("chat.use");
  return wrap(() => chat.setMute(user.id, id.parse(chatId), hours === null ? null : z.number().int().min(0).max(24 * 365).parse(hours)));
}

export async function startDmAction(otherUserId: string): Promise<ChatResult<string>> {
  const { user } = await requirePermission("chat.use");
  return wrap(async () => (await chat.startDm(user.id, id.parse(otherUserId))).id);
}

export async function createGroupAction(name: string, memberIds: string[]): Promise<ChatResult<string>> {
  const { user } = await requirePermission("chat.use");
  return wrap(async () => (await chat.createGroup(user.id, z.string().trim().min(2, "Name the group.").max(80).parse(name), z.array(id).max(200).parse(memberIds))).id);
}

export async function manageGroupAction(chatId: string, change: { add?: string[]; remove?: string[]; rename?: string; leave?: boolean }): Promise<ChatResult> {
  const { user } = await requirePermission("chat.use");
  return wrap(() => chat.manageGroup(user.id, id.parse(chatId), { add: change.add?.map((x) => id.parse(x)), remove: change.remove?.map((x) => id.parse(x)), rename: change.rename?.slice(0, 80), leave: change.leave }));
}

export async function searchAction(q: string): Promise<ChatResult<Array<{ id: string; chatId: string; body: string; at: string; who: string; where: string }>>> {
  const { user } = await requirePermission("chat.use");
  return wrap(async () =>
    (await chat.searchMessages(user.id, z.string().max(200).parse(q))).map((m) => ({ id: m.id, chatId: m.chatId, body: m.body, at: m.createdAt.toISOString(), who: m.sender ? (m.sender.name ?? m.sender.email) : "Pinta", where: m.chat.kind === "DM" ? "Direct message" : (m.chat.name ?? "Group") })),
  );
}

export async function unreadAction(): Promise<number> {
  const { user } = await requirePermission("chat.use");
  return chat.totalUnread(user.id);
}

export async function shareRecordAction(chatId: string, type: string, recordId: string, note: string): Promise<ChatResult<{ id: string }>> {
  const { user } = await requirePermission("chat.use");
  return wrap(async () => ({ id: (await chat.sendMessage(user, id.parse(chatId), { body: note.slice(0, 1000), shared: { type, id: id.parse(recordId) } })).id }));
}
