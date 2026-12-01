import "server-only";

import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { PUSH_KINDS, sendPush } from "@/lib/push";

export interface NotifyInput {
  /** "leave.decided", "payslip.ready", "announcement", "job.assigned", … */
  kind: string;
  title: string;
  body?: string;
  href?: string;
  /** Also e-mail each recipient (respects their emailPreferences[kind] === false opt-out). */
  email?: boolean;
  /** Also send a phone push to subscribed devices. Defaults to true for the kinds in PUSH_KINDS. */
  push?: boolean;
}

/** Create in-app notifications (and optionally e-mails) for a set of users. */
export async function notify(userIds: readonly string[], input: NotifyInput): Promise<number> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return 0;
  await db.notification.createMany({
    data: ids.map((userId) => ({
      userId,
      kind: input.kind,
      title: input.title,
      body: input.body ?? null,
      href: input.href ?? null,
    })),
  });
  if (input.email) {
    const users = await db.user.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { email: true, emailPreferences: true },
    });
    for (const u of users) {
      const prefs = (u.emailPreferences ?? {}) as Record<string, boolean>;
      if (prefs[input.kind] === false) continue;
      await sendMail({
        to: u.email,
        subject: input.title,
        text: `${input.body ?? ""}${input.href ? `\n\nOpen in Pinta: ${process.env.APP_URL ?? ""}${input.href}` : ""}`,
      }).catch((e: unknown) => console.error("notify email failed", e));
    }
  }
  if (input.push ?? PUSH_KINDS.has(input.kind)) {
    await sendPush(ids, { title: input.title, body: input.body, href: input.href, tag: input.kind }).catch((e: unknown) => console.error("notify push failed", e));
  }
  return ids.length;
}

/** All active users holding any of the given roles. */
export async function usersWithRoles(roleKeys: readonly string[]): Promise<string[]> {
  const rows = await db.user.findMany({
    where: { roleKey: { in: [...roleKeys] }, isActive: true },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}
