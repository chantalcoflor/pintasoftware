import { NextResponse, after } from "next/server";

import { rejectSignature, tooLarge } from "@/lib/webhook-guard";
import { env, isWhatsAppConfigured } from "@/lib/env";
import { db } from "@/lib/db";
import { verifyMetaSignature } from "@/modules/inbox/rules";
import { ingestInbound } from "@/modules/inbox/service";
import { storeWebhook } from "@/modules/crm/website";

/** Meta webhook verification (hub.challenge). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (isWhatsAppConfigured() && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === env().WHATSAPP_VERIFY_TOKEN) {
    return new NextResponse(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new NextResponse("forbidden", { status: 403 });
}

interface WaChange {
  value: {
    contacts?: Array<{ profile?: { name?: string }; wa_id: string }>;
    messages?: Array<{ id: string; from: string; timestamp: string; type: string; text?: { body: string }; image?: { id: string; caption?: string; mime_type?: string }; document?: { id: string; filename?: string; caption?: string; mime_type?: string }; location?: { latitude: number; longitude: number; name?: string; address?: string } }>;
    statuses?: Array<{ id: string; status: "sent" | "delivered" | "read" | "failed"; timestamp: string; errors?: Array<{ title?: string }> }>;
  };
}

/** Inbound messages and delivery/read statuses ("messages" field). */
export async function POST(req: Request) {
  if (!isWhatsAppConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const raw = await req.text();
  const big = tooLarge(raw);
  if (big) return big;
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), env().META_APP_SECRET!)) return rejectSignature("whatsapp");
  const body = JSON.parse(raw) as { entry?: Array<{ id: string; changes?: WaChange[] }> };
  after(async () => {
    for (const entry of body.entry ?? []) {
      for (const ch of entry.changes ?? []) {
        const v = ch.value;
        for (const m of v.messages ?? []) {
          if (!(await storeWebhook("whatsapp", m.id, m.type, m))) continue;
          const name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ?? null;
          const text =
            m.text?.body ??
            m.image?.caption ??
            m.document?.caption ??
            (m.location ? `Location: ${m.location.name ?? ""} ${m.location.address ?? ""} https://maps.google.com/?q=${m.location.latitude},${m.location.longitude}`.trim() : null) ??
            `[${m.type}]`;
          const media = m.image ?? m.document;
          await ingestInbound({
            channel: "WHATSAPP",
            externalThreadId: m.from,
            externalId: m.id,
            customer: { name, whatsappId: m.from, phone: `+${m.from}` },
            body: text,
            attachments: media ? [{ name: (m.document?.filename ?? m.type) as string, mimeType: media.mime_type, url: `whatsapp-media:${media.id}` }] : undefined,
            at: new Date(Number(m.timestamp) * 1000),
            createLead: true,
          });
          await db.webhookInbox.updateMany({ where: { provider: "whatsapp", eventId: m.id }, data: { processedAt: new Date() } });
        }
        for (const s of v.statuses ?? []) {
          const at = new Date(Number(s.timestamp) * 1000);
          await db.message.updateMany({
            where: { channel: "WHATSAPP", externalId: s.id },
            data: s.status === "delivered" ? { deliveredAt: at } : s.status === "read" ? { readAt: at } : s.status === "failed" ? { error: s.errors?.[0]?.title ?? "Failed" } : {},
          });
        }
      }
    }
  });
  return NextResponse.json({ ok: true });
}
