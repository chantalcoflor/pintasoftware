import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, can, requirePermission } from "@/lib/auth/permissions";
import { hasRecentReauth } from "@/modules/me/reauth";
import { slipFileName } from "@/modules/payroll/payslip-layout";
import { renderPayslip } from "@/modules/payroll/payslip-pdf";
import { payslipsForPdf, toViews } from "@/modules/payroll/queries";

/** One payslip as PDF: the employee's own (once released) or anyone with payroll.view. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requirePermission(["payroll.view", "me.payslips"]);
    const { id } = await params;
    const [slip] = await payslipsForPdf({ id });
    const own = slip && user.employeeId === slip.employeeId && slip.releasedAt !== null;
    if (!slip || (!own && !can(user, "payroll.view"))) return NextResponse.json({ error: "Not found" }, { status: 404 });
    // Employees confirm their password or PIN before opening a payslip (a shared or lost phone)
    if (own && !can(user, "payroll.view") && !(await hasRecentReauth(user.id))) return NextResponse.json({ error: "reauth" }, { status: 403 });
    const [view] = await toViews([slip]);
    const pdf = await renderPayslip(view!);
    await audit({ actorId: user.id, action: own ? "READ_SENSITIVE" : "EXPORT", entity: "Payslip", entityId: slip.id });
    const name = `Pinta payslip ${slipFileName(slip.run.period.code, slip.seq, slip.employee.lastName, slip.employee.firstName)}`;
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
