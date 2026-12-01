import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { reportFor } from "@/modules/reports/registry";
import { parseFilters, reportXlsx } from "@/modules/reports/run";

/** One report as Excel, with the page's filters. */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    const { user } = await requirePermission("reports.view");
    const def = reportFor((await params).key);
    if (!def || !user.permissions.has(def.permission)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const f = parseFilters(Object.fromEntries(new URL(req.url).searchParams));
    const r = await def.run(f);
    const file = await reportXlsx(def, f, r);
    await audit({ actorId: user.id, action: "EXPORT", entity: "Report", entityId: def.key, after: { ...f, rows: r.rows.length } });
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Pinta ${def.title} ${f.from} to ${f.to}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
