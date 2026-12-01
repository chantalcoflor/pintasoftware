/**
 * Internal messaging (Stage 15): pure rules shared by the server and the browser.
 */

export const MAX_MESSAGE_LENGTH = 4000;
/** People can edit or delete their own message for this long. */
export const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const REACTIONS = ["👍", "❤️", "😂", "🎉", "🙏", "✅"] as const;

export type ChatKind = "DM" | "GROUP" | "DEPARTMENT" | "COMPANY";

/** "@juan" or "@juan.dela.cruz" → usernames, lower-cased, unique, in order. */
export function parseMentions(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/(^|[\s(])@([a-z0-9][a-z0-9._-]{1,40})/gi)) {
    const u = m[2]!.replace(/[._-]+$/, "").toLowerCase();
    if (!out.includes(u)) out.push(u);
  }
  return out;
}

/** "@everyone" / "@channel" notifies the whole chat (only in group, department and company chats). */
export const mentionsEveryone = (body: string) => /(^|\s)@(everyone|channel)\b/i.test(body);

/** A DM's stable key so two people always share one conversation. */
export const dmKey = (a: string, b: string) => [a, b].sort().join(":");

/** Messages newer than the member's last read, not their own and not deleted. */
export function unreadCount(messages: ReadonlyArray<{ senderId: string | null; createdAt: Date; deletedAt?: Date | null }>, userId: string, lastReadAt: Date | null): number {
  return messages.filter((m) => m.senderId !== userId && !m.deletedAt && (!lastReadAt || m.createdAt > lastReadAt)).length;
}

/** Who has read up to a message ("Seen by …"), from the members' last-read times. */
export function seenBy(message: { createdAt: Date; senderId: string | null }, members: ReadonlyArray<{ userId: string; name: string; lastReadAt: Date | null }>): string[] {
  return members.filter((m) => m.userId !== message.senderId && m.lastReadAt && m.lastReadAt >= message.createdAt).map((m) => m.name);
}

export function canEdit(message: { senderId: string | null; createdAt: Date; deletedAt: Date | null }, userId: string, now = new Date()): boolean {
  return message.senderId === userId && !message.deletedAt && now.getTime() - message.createdAt.getTime() <= EDIT_WINDOW_MS;
}

export const isMuted = (mutedUntil: Date | null, now = new Date()) => Boolean(mutedUntil && mutedUntil > now);

/** Pinta records that can be shared into a chat, and where they open (access is still checked there). */
export const SHAREABLE = {
  JobOrder: { label: "Job order", href: (id: string) => `/engineering/jobs/${id}` },
  Quotation: { label: "Quotation", href: (id: string) => `/engineering/quotations/${id}` },
  SiteInspection: { label: "Inspection", href: (id: string) => `/engineering/inspections/${id}` },
  LeaveRequest: { label: "Leave request", href: () => "/admin/leave" },
  Lead: { label: "Lead", href: (id: string) => `/engineering/leads?lead=${id}` },
  Announcement: { label: "Announcement", href: (id: string) => `/announcements/${id}` },
} as const;
export type ShareType = keyof typeof SHAREABLE;
export const isShareType = (t: string): t is ShareType => t in SHAREABLE;

/** Snippet for notifications and the chat list (no markdown, one line). */
export function preview(body: string, max = 80): string {
  const one = body.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** Messages older than the retention period (0 = keep forever). */
export function retentionCutoff(retentionDays: number, now = new Date()): Date | null {
  return retentionDays > 0 ? new Date(now.getTime() - retentionDays * 86_400_000) : null;
}
