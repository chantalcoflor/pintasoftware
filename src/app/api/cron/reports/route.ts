import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron/auth";
import { recordJob } from "@/lib/cron/record";
import { sendWeeklyReports } from "@/modules/reports/weekly";

export const maxDuration = 120;

/** Mondays 07:00 Manila: scheduled report e-mails. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await recordJob("reports.weekly", () => sendWeeklyReports())) });
}
