import { NextResponse, after } from "next/server";

import { company } from "@/config/company";
import { rejectSignature, tooLarge } from "@/lib/webhook-guard";
import { env, isViberConfigured } from "@/lib/env";
import { db } from "@/lib/db";
import { verifyViberSignature } from "@/modules/inbox/rules";
import { ingestInbound } from "@/modules/inbox/service";
import { storeWebhook } from "@/modules/crm/website";

interface ViberEvent {
  event: "webhook" | "conversation_started" | "message" | "subscribed" | "unsubscribed" | "delivered" | "seen" | "failed";
  timestamp: number;
  message_token?: number;
  user?: { id: string; name?: string };
  sender?: { id: string; name?: string };
  user_id?: string;
  message?: { type: string; text?: string; media?: string; file_name?: string };
}

/** Viber REST bot: set_webhook points here. */
export async function POST(req: Request) {
  if (!isViberConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const raw = await req.text();
  const big = tooLarge(raw);
  if (big) return big;
  if (!verifyViberSignature(raw, req.headers.get("x-viber-content-signature"), env().VIBER_BOT_TOKEN!)) return rejectSignature("viber");
  const ev = JSON.parse(raw) as ViberEvent;
  if (ev.event === "webhook") return NextResponse.json({ ok: true });
  if (ev.event === "conversation_started") {
    // One welcome message (allowed before the user subscribes) as the response body
    return NextResponse.json({ sender: { name: company.brandName }, type: "text", text: `Hi! This is ${company.brandName}. Send us your question and photos of the area; our team replies during office hours (${company.hours.display}).` });
  }
  after(async () => {
    const userId = ev.sender?.id ?? ev.user?.id ?? ev.user_id;
    if (!userId) return;
    if (ev.event === "unsubscribed") {
      await db.customer.updateMany({ where: { viberUserId: userId }, data: { tags: { push: "viber-unsubscribed" } } });
      return;
    }
    if (ev.event === "seen" || ev.event === "delivered") {
      await db.message.updateMany({ where: { channel: "VIBER", externalId: String(ev.message_token) }, data: ev.event === "seen" ? { readAt: new Date(ev.timestamp) } : { deliveredAt: new Date(ev.timestamp) } });
      return;
    }
    if (ev.event !== "message" || !ev.message) return;
    const id = String(ev.message_token ?? `${userId}-${ev.timestamp}`);
    if (!(await storeWebhook("viber", id, ev.event, ev))) return;
    await ingestInbound({
      channel: "VIBER",
      externalThreadId: userId,
      externalId: id,
      customer: { name: ev.sender?.name ?? null, viberUserId: userId },
      body: ev.message.text ?? `[${ev.message.type}]`,
      attachments: ev.message.media ? [{ name: ev.message.file_name ?? ev.message.type, url: ev.message.media }] : undefined,
      at: new Date(ev.timestamp),
      createLead: true,
    });
  });
  return NextResponse.json({ ok: true });
}

