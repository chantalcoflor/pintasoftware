import "server-only";

import { sendNotification, setVapidDetails } from "web-push";

import { db } from "@/lib/db";
import { env, isPushConfigured } from "@/lib/env";

export interface PushPayload {
  title: string;
  body?: string;
  href?: string;
  tag?: string;
}

/** Kinds that reach phones when the employee turned notifications on (Stage 12). */
export const PUSH_KINDS = new Set(["leave.decided", "payslip.ready", "job.assigned", "time.decided", "hr.change_request", "selfservice.decided", "chat.message"]);

let configured = false;
function configure() {
  if (configured) return;
  const e = env();
  setVapidDetails(e.VAPID_SUBJECT, e.VAPID_PUBLIC_KEY!, e.VAPID_PRIVATE_KEY!);
  configured = true;
}

/** Send to every subscribed device of these users. Gone subscriptions (404/410) are removed. */
export async function sendPush(userIds: readonly string[], payload: PushPayload): Promise<number> {
  if (!isPushConfigured() || !userIds.length) return 0;
  configure();
  const subs = await db.pushSubscription.findMany({ where: { userId: { in: [...userIds] }, user: { isActive: true } } });
  let sent = 0;
  // Payloads carry only a title, a short body and a link: no amounts or IDs beyond the URL
  const body = JSON.stringify({ title: payload.title, body: payload.body?.slice(0, 160), href: payload.href, tag: payload.tag });
  for (const s of subs) {
    try {
      await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 60 * 60 * 24 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
      else console.error("push failed", code ?? (e instanceof Error ? e.message : e));
    }
  }
  return sent;
}
