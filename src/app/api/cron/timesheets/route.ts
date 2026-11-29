import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron/auth";
import { runTimesheetJob } from "@/modules/timekeeping/service";

/** Nightly (23:00 Manila): build today's and yesterday's timesheets from punches. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  const count = await runTimesheetJob();
  return NextResponse.json({ ok: true, count });
}
