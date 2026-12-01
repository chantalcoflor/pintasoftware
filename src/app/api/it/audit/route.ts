import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, can, requirePermission } from "@/lib/auth/permissions";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { auditFilters, auditRows, csvCell, maskSnapshot } from "@/modules/it/audit-query";

/** CSV of the audit log with the page's filters (at most 50,000 rows). */
export async function GET(req: Request) {
  try {
    const { user } = await requirePermission("audit.view");
    const f = auditFilters(Object.fromEntries(new URL(req.url).searchParams));
    const rows = await auditRows(f, 50_000);
    const pay = can(user, "hr.viewSalary");
    await audit({ actorId: user.id, action: "EXPORT", entity: "AuditLog", after: { ...f, rows: rows.length } });
    const lines = [
      "When (Manila),Actor,Action,Entity,Entity id,IP,Before,After",
      ...rows.map((r) =>
        [formatManila(r.at, "yyyy-MM-dd HH:mm:ss"), csvCell(r.actor?.name ?? r.actor?.email ?? "system"), r.action, r.entity, csvCell(r.entityId ?? ""), r.ip ?? "", csvCell(maskSnapshot(r.before, pay)), csvCell(maskSnapshot(r.after, pay))].join(","),
      ),
    ];
    return new NextResponse(`\uFEFF${lines.join("\n")}`, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="Pinta audit log ${toManilaYmd()}.csv"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
