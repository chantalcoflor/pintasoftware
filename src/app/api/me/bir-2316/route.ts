import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { maskValue, decryptOptional } from "@/lib/crypto";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { bir2316Available } from "@/modules/me/annual";
import { renderAnnualSummary } from "@/modules/me/annual-pdf";
import { yearTotals } from "@/modules/me/queries";
import { hasRecentReauth } from "@/modules/me/reauth";

/** The employee's own annual compensation summary (data for BIR 2316), after re-auth. */
export async function GET(req: Request) {
  try {
    const { user } = await requirePermission("me.payslips");
    if (!user.employeeId) return NextResponse.json({ error: "Not linked" }, { status: 404 });
    if (!(await hasRecentReauth(user.id))) return NextResponse.json({ error: "reauth" }, { status: 403 });
    const today = toManilaYmd();
    const year = Number(new URL(req.url).searchParams.get("year")) || Number(today.slice(0, 4));
    if (!bir2316Available(year, today)) return NextResponse.json({ error: "Available from December." }, { status: 404 });
    const e = await db.employee.findUniqueOrThrow({ where: { id: user.employeeId }, select: { firstName: true, lastName: true, employeeNo: true, tinEnc: true } });
    const totals = await yearTotals(user.employeeId, year);
    const pdf = await renderAnnualSummary({ year, name: `${e.firstName} ${e.lastName}`, employeeNo: e.employeeNo, tinMasked: maskValue(decryptOptional(e.tinEnc)) || "not on file", totals });
    await audit({ actorId: user.id, action: "READ_SENSITIVE", entity: "AnnualCompensation", entityId: `${user.employeeId}:${year}` });
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="Pinta annual compensation ${year}.pdf"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
