import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { env, isWebsiteApiConfigured } from "@/lib/env";

/** Proxy a website upload (proof of payment, site photo) so the API key never reaches the browser. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requirePermission(["crm.view", "inbox.view", "accounting.view"]);
    const { id } = await params;
    if (!/^[\w-]{5,60}$/.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!isWebsiteApiConfigured()) return NextResponse.json({ error: "The website API isn't connected yet." }, { status: 503 });
    const e = env();
    const res = await fetch(`${e.WEBSITE_API_BASE!.replace(/\/+$/, "")}/uploads/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${e.WEBSITE_API_KEY}` }, signal: AbortSignal.timeout(20_000), cache: "no-store" });
    if (!res.ok) return NextResponse.json({ error: "Not found" }, { status: res.status === 404 ? 404 : 502 });
    await audit({ actorId: user.id, action: "READ_SENSITIVE", entity: "WebsiteUpload", entityId: id });
    return new NextResponse(res.body, {
      headers: {
        "Content-Type": res.headers.get("content-type") ?? "application/octet-stream",
        "Content-Disposition": res.headers.get("content-disposition") ?? "inline",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
