import "server-only";

import { db } from "@/lib/db";

export const EMAIL_PREFERENCE_KINDS = [
  { kind: "leave.decided", label: "Leave decisions" },
  { kind: "payslip.ready", label: "Payslip ready" },
  { kind: "announcement", label: "Urgent announcements" },
  { kind: "job.assigned", label: "New job assignments" },
  { kind: "inbox.assigned", label: "Conversations assigned to me" },
] as const;

export async function bellData(userId: string) {
  const [unread, latest] = await Promise.all([
    db.notification.count({ where: { userId, readAt: null } }),
    db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        title: true,
        body: true,
        href: true,
        readAt: true,
        createdAt: true,
        kind: true,
      },
    }),
  ]);
  return { unread, latest };
}

export type BellData = Awaited<ReturnType<typeof bellData>>;

export const PAGE_SIZE = 30;

export async function listNotifications(userId: string, page: number) {
  const [total, rows] = await Promise.all([
    db.notification.count({ where: { userId } }),
    db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);
  return { total, rows, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export async function emailPreferences(userId: string): Promise<Record<string, boolean>> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { emailPreferences: true } });
  return (u?.emailPreferences ?? {}) as Record<string, boolean>;
}
