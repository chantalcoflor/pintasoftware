import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron/auth";
import { recordJob } from "@/lib/cron/record";
import { reconcileWebsite } from "@/modules/crm/website";

export const maxDuration = 120;

/** Every 15 minutes: leads and orders updated since the last sync (catches missed webhooks). */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await recordJob("website.sync", () => reconcileWebsite())) });
}
