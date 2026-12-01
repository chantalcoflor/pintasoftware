import { NextResponse, after } from "next/server";

import { rejectSignature, tooLarge } from "@/lib/webhook-guard";
import { env, isMessengerConfigured } from "@/lib/env";
import { db } from "@/lib/db";
import { verifyMetaSignature } from "@/modules/inbox/rules";
import { ingestInbound } from "@/modules/inbox/service";
import { storeWebhook } from "@/modules/crm/website";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (isMessengerConfigured() && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === (env().WHATSAPP_VERIFY_TOKEN ?? "")) {
    return new NextResponse(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new NextResponse("forbidden", { status: 403 });
}

interface MsgEvent {
  sender: { id: string };
  timestamp: number;
  message?: { mid: string; text?: string; is_echo?: boolean; attachments?: Array<{ type: string; payload?: { url?: string } }> };
  postback?: { mid?: string; title?: string; payload?: string };
  read?: { watermark: number };
}

/** Page messages and postbacks. */
export async function POST(req: Request) {
  if (!isMessengerConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const raw = await req.text();
  const big = tooLarge(raw);
  if (big) return big;
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), env().META_APP_SECRET!)) return rejectSignature("messenger");
  const body = JSON.parse(raw) as { object?: string; entry?: Array<{ messaging?: MsgEvent[] }> };
  after(async () => {
    for (const entry of body.entry ?? []) {
      for (const ev of entry.messaging ?? []) {
        if (ev.message?.is_echo) continue;
        if (ev.read) {
          await db.message.updateMany({ where: { channel: "MESSENGER", direction: "OUT", readAt: null, sentAt: { lte: new Date(ev.read.watermark) }, conversation: { externalThreadId: ev.sender.id } }, data: { readAt: new Date() } });
          continue;
        }
        const id = ev.message?.mid ?? ev.postback?.mid ?? `${ev.sender.id}-${ev.timestamp}`;
        if (!(await storeWebhook("messenger", id, ev.message ? "message" : "postback", ev))) continue;
        await ingestInbound({
          channel: "MESSENGER",
          externalThreadId: ev.sender.id,
          externalId: id,
          customer: { name: null, messengerPsid: ev.sender.id },
          body: ev.message?.text ?? (ev.postback ? `[${ev.postback.title ?? ev.postback.payload}]` : "[attachment]"),
          attachments: ev.message?.attachments?.map((a) => ({ name: a.type, url: a.payload?.url })),
          at: new Date(ev.timestamp),
          createLead: true,
        });
      }
    }
  });
  return NextResponse.json({ ok: true });
}
