import type { Metadata } from "next";

import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { ChatApp, type ChatListItem, type OpenChat } from "@/modules/chat/components/chat-app";
import { isMuted } from "@/modules/chat/logic";
import { listChats, markRead, openChat, syncChannels } from "@/modules/chat/service";

export const metadata: Metadata = { title: "Messages" };

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { user } = await requireUser({ permission: "chat.use", path: "/chat" });
  await syncChannels();
  const c = (await searchParams).c;
  let open: OpenChat | null = null;
  if (c) {
    try {
      const r = await openChat(c, user.id);
      await markRead(c, user.id);
      const names = new Map(r.members.map((m) => [m.userId, m.user.name ?? m.user.email]));
      const other = r.chat.kind === "DM" ? r.members.find((m) => m.userId !== user.id) : null;
      open = {
        id: r.chat.id,
        kind: r.chat.kind,
        name: r.chat.kind === "DM" ? (other ? names.get(other.userId)! : "Former colleague") : (r.chat.name ?? "Group"),
        description: r.chat.description,
        myRole: r.me.role,
        muted: isMuted(r.me.mutedUntil),
        members: r.members.map((m) => ({ userId: m.userId, name: names.get(m.userId)!, username: m.user.username, lastReadAt: m.lastReadAt?.toISOString() ?? null, role: m.role })),
        pinned: r.pinned.map((p) => ({ id: p.id, body: p.body, senderName: p.sender ? (p.sender.name ?? p.sender.email) : "Pinta" })),
        hasMore: r.hasMore,
        messages: r.messages.map((m) => ({
          id: m.id,
          body: m.body,
          senderId: m.senderId,
          senderName: m.sender ? (m.sender.name ?? m.sender.email) : null,
          mine: m.senderId === user.id,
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
            m.reactions.reduce<Record<string, string[]>>((acc, x) => {
              (acc[x.emoji] ??= []).push(x.userId);
              return acc;
            }, {}),
          ).map(([emoji, users]) => ({ emoji, count: users.length, mine: users.includes(user.id) })),
        })),
      };
    } catch {
      open = null;
    }
  }
  const [chats, people] = await Promise.all([
    listChats(user.id),
    db.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, username: true, employee: { select: { department: { select: { name: true } } } } } }),
  ]);
  return (
    <div className="space-y-3">
      <h1 className="sr-only">Messages</h1>
      <ChatApp
        chats={chats.map((x): ChatListItem => ({ ...x, lastAt: x.lastAt.toISOString() }))}
        open={open}
        people={people.map((p) => ({ id: p.id, name: p.name ?? p.email, username: p.username, department: p.employee?.department.name ?? null }))}
        meId={user.id}
      />
    </div>
  );
}
