import { zipSync } from "fflate";
import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { DEFAULT_LAYOUT, slipFileName, type PackLayout, type Paper } from "@/modules/payroll/payslip-layout";
import { renderCashBreakdown, renderPayslip, renderPrintPack, renderReleaseSheet } from "@/modules/payroll/payslip-pdf";
import { payslipsForPdf, toViews } from "@/modules/payroll/queries";

/**
 * Payslips of a run for printing. ?output=pack (3-up PDF, default) | zip (1-up PDFs) |
 * release (signature sheet) | cash (denomination breakdown); filters: department, cash=1,
 * ids=a,b; sort=dept|name; perPage=1|2|3; paper=A4|LETTER|LEGAL. Drafts carry a watermark.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requirePermission("payroll.view");
    const { id } = await params;
    const run = await db.payrollRun.findUnique({ where: { id }, include: { period: true } });
    if (!run) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const q = new URL(req.url).searchParams;
    const output = q.get("output") ?? "pack";
    const dept = q.get("department") ?? "";
    const ids = (q.get("ids") ?? "").split(",").filter(Boolean);
    const layout: PackLayout = {
      ...DEFAULT_LAYOUT,
      perPage: (["1", "2", "3"].includes(q.get("perPage") ?? "") ? Number(q.get("perPage")) : 3) as 1 | 2 | 3,
      paper: (["A4", "LETTER", "LEGAL"].includes(q.get("paper") ?? "") ? q.get("paper") : "A4") as Paper,
    };
    let views = await toViews(await payslipsForPdf({ runId: id, ...(ids.length ? { employeeId: { in: ids } } : {}) }));
    // Zero-pay slips are listed, not printed
    const skipped = views.filter((v) => v.gross === 0 && v.net <= 0).map((v) => v.name);
    views = views.filter((v) => !(v.gross === 0 && v.net <= 0));
    if (dept) views = views.filter((v) => v.department === dept);
    if (q.get("cash") === "1") views = views.filter((v) => v.payMethod === "CASH");
    views.sort((a, b) =>
      q.get("sort") === "name" ? a.name.localeCompare(b.name) : (a.department ?? "").localeCompare(b.department ?? "") || a.name.localeCompare(b.name),
    );
    if (!views.length) return NextResponse.json({ error: "No payslips match those options." }, { status: 404 });
    const code = run.period.code;
    let body: Uint8Array;
    let type = "application/pdf";
    let name: string;
    if (output === "zip") {
      const files: Record<string, Uint8Array> = {};
      for (const v of views) files[slipFileName(code, v.seq, v.lastName, v.firstName)] = new Uint8Array(await renderPayslip(v));
      body = zipSync(files, { level: 0 });
      type = "application/zip";
      name = `Pinta payslips ${code}.zip`;
    } else if (output === "release") {
      body = new Uint8Array(await renderReleaseSheet(views, code));
      name = `Pinta release sheet ${code}.pdf`;
    } else if (output === "cash") {
      body = new Uint8Array(await renderCashBreakdown(views.filter((v) => v.payMethod === "CASH"), code));
      name = `Pinta cash breakdown ${code}.pdf`;
    } else {
      body = new Uint8Array(await renderPrintPack(views, layout));
      name = `Pinta payslips ${code}.pdf`;
    }
    await audit({ actorId: user.id, action: "EXPORT", entity: "PayrollRun", entityId: id, after: { output, payslips: views.length, department: dept || null, skipped } });
    return new NextResponse(body as BodyInit, {
      headers: {
        "Content-Type": type,
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
        ...(skipped.length ? { "X-Pinta-Skipped": String(skipped.length) } : {}),
      },
    });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
