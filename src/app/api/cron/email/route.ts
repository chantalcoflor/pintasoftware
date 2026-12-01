import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron/auth";
import { recordJob } from "@/lib/cron/record";
import { pollMailbox } from "@/lib/integrations/channels/imap";

export const maxDuration = 60;

/** Every 2 minutes: new mail in the shared mailbox becomes inbox messages. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await recordJob("email.poll", () => pollMailbox())) });
}
