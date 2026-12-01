import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron/auth";
import { recordJob } from "@/lib/cron/record";
import { dailyScan, runDue } from "@/modules/automations/engine";

export const maxDuration = 120;

/** Every 15 minutes: delayed automations that are due. With ?daily=1 (07:00 Manila) also the date-based scan. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  const daily = new URL(request.url).searchParams.has("daily");
  return NextResponse.json({
    ok: true,
    ...(await recordJob(daily ? "automations.daily" : "automations", async () => ({ scanned: daily ? await dailyScan() : 0, ran: await runDue() }))),
  });
}
