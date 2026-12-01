import { NextResponse, after } from "next/server";

import { rejectSignature, tooLarge } from "@/lib/webhook-guard";
import { env, isWebsiteWebhookConfigured } from "@/lib/env";
import { verifyWebsiteSignature, type WebsiteEvent } from "@/lib/integrations/website/contract";
import { processPendingWebsiteEvents, storeWebhook } from "@/modules/crm/website";

export const maxDuration = 60;

/**
 * Website → Pinta (coverallwebsite docs/crm-integration.md). Verify X-CPPMI-Signature on the
 * raw body, store by X-CPPMI-Delivery (idempotent), answer 200 at once, process afterwards.
 */
export async function POST(req: Request) {
  if (!isWebsiteWebhookConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const raw = await req.text();
  const big = tooLarge(raw);
  if (big) return big;
  const check = verifyWebsiteSignature(raw, req.headers.get("x-cppmi-signature"), env().WEBSITE_WEBHOOK_SECRET!);
  if (!check.ok) return rejectSignature("website");
  let evt: WebsiteEvent;
  try {
    evt = JSON.parse(raw) as WebsiteEvent;
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const id = req.headers.get("x-cppmi-delivery") ?? evt.id;
  if (!id || !evt.event) return NextResponse.json({ error: "missing event id" }, { status: 400 });
  const fresh = await storeWebhook("website", id, evt.event, evt);
  if (fresh) after(() => processPendingWebsiteEvents().then(() => undefined));
  return NextResponse.json({ ok: true, duplicate: !fresh });
}
