import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron/auth";
import { runHrDailyJob } from "@/modules/hr/daily-job";

export async function GET(request: Request) {
  if (!isCronAuthorized(request))
    return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  const result = await runHrDailyJob();
  return NextResponse.json({ ok: true, ...result });
}
