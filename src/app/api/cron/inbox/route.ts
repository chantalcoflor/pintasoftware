import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron/auth";
import { db } from "@/lib/db";
import { deliverWebsiteOutbox } from "@/lib/integrations/website/client";
import { processPendingWebsiteEvents } from "@/modules/crm/website";
import { escalateOverdue, flushChannelOutbox, wakeSnoozed } from "@/modules/inbox/service";

export const maxDuration = 60;

/** Every 5 minutes: unprocessed webhooks, outbox retries, snoozes, SLA escalations. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  const events = await processPendingWebsiteEvents(50);
  const channel = await flushChannelOutbox();
  const due = await db.outbox.findMany({ where: { kind: "WEBSITE_API", status: "PENDING", nextAttemptAt: { lte: new Date() } }, take: 50 });
  let website = 0;
  for (const r of due) if (await deliverWebsiteOutbox(r.id)) website++;
  const woke = await wakeSnoozed();
  const escalated = await escalateOverdue();
  await db.jobRun.create({ data: { name: "inbox", finishedAt: new Date(), ok: true, summary: JSON.stringify({ events, channel, website, woke, escalated }) } }).catch(() => undefined);
  return NextResponse.json({ ok: true, events, channel, website, woke, escalated });
}
