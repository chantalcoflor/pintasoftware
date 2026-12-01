import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { readBlob } from "@/lib/uploads";
import { jobForToken, portalPhotoIds } from "@/modules/ops/portal";

/** A job photo for the customer link: only photos attached to that job's field reports. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; uploadId: string }> }) {
  const { token, uploadId } = await params;
  const job = await jobForToken(token);
  if (!job || !portalPhotoIds(job.dailyReports).has(uploadId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const u = await db.upload.findUnique({ where: { id: uploadId } });
  if (!u || !u.mime.startsWith("image/")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(new Uint8Array(await readBlob(u.storageKey)), { headers: { "Content-Type": u.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}
