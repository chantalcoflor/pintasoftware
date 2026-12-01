import "server-only";

import { NextResponse } from "next/server";

import { rateLimit } from "@/lib/rate-limit";
import { requestMeta } from "@/lib/request";

/** Webhook bodies are small JSON; anything larger is refused before parsing. */
export const MAX_WEBHOOK_BYTES = 1024 * 1024;

export function tooLarge(raw: string) {
  return raw.length > MAX_WEBHOOK_BYTES ? new NextResponse("payload too large", { status: 413 }) : null;
}

/** A bad signature: 401, or 429 once an address keeps trying (20 failures per 10 minutes). */
export async function rejectSignature(provider: string) {
  const { ip } = await requestMeta();
  const ok = await rateLimit(`webhook-bad:${provider}:${ip ?? "unknown"}`, 20, 10 * 60_000);
  return ok ? new NextResponse("bad signature", { status: 401 }) : new NextResponse("too many bad requests", { status: 429 });
}
