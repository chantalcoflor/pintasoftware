import "server-only";

import { db } from "@/lib/db";
import { notify } from "@/lib/notify";

import { targetUsers } from "./queries";

/**
 * Fan out notifications for announcements whose publish time has come and that
 * haven't been announced yet. Safe to call repeatedly (claims each row first).
 */
export async function publishDueAnnouncements(now = new Date()): Promise<number> {
  const due = await db.announcement.findMany({
    where: {
      notifiedAt: null,
      publishAt: { lte: now },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { id: true },
    take: 50,
  });
  let sent = 0;
  for (const { id } of due) {
    // Claim the row so concurrent callers don't notify twice.
    const claimed = await db.announcement.updateMany({
      where: { id, notifiedAt: null },
      data: { notifiedAt: now },
    });
    if (claimed.count === 0) continue;
    const a = await db.announcement.findUniqueOrThrow({ where: { id } });
    const users = (await targetUsers(a)).map((u) => u.id).filter((uid) => uid !== a.createdById);
    await notify(users, {
      kind: "announcement",
      title: a.priority === "URGENT" ? `Urgent: ${a.title}` : a.title,
      body: a.body.replace(/[#*_>`[\]]/g, "").slice(0, 180),
      href: `/announcements/${a.id}`,
      email: a.priority === "URGENT",
      push: a.priority === "URGENT",
    });
    sent++;
  }
  return sent;
}

let lastRun = 0;
/** Cheap opportunistic trigger (at most once a minute per server instance). */
export async function maybePublishDue(): Promise<void> {
  const nowMs = Date.now();
  if (nowMs - lastRun < 60_000) return;
  lastRun = nowMs;
  await publishDueAnnouncements().catch((e: unknown) =>
    console.error("publishDueAnnouncements failed", e),
  );
}
