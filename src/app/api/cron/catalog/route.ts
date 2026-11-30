import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron/auth";
import { syncCatalog } from "@/modules/crm/website";

export const maxDuration = 120;

/** Nightly: products, variants and colors from the website. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await syncCatalog()) });
}
