import ExcelJS from "exceljs";
import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { centavosToPesos } from "@/lib/money";

/** Payroll register for a run (one row per payslip) as Excel. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requirePermission("payroll.view");
    const { id } = await params;
    const run = await db.payrollRun.findUnique({
      where: { id },
      include: { period: true, payslips: { orderBy: { seq: "asc" }, include: { employee: { select: { employeeNo: true, firstName: true, lastName: true } } } } },
    });
    if (!run) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const wb = new ExcelJS.Workbook();
    wb.creator = "Pinta";
    const ws = wb.addWorksheet(`Register ${run.period.code}`);
    type Slip = NonNullable<typeof run>["payslips"][number];
    const cols: Array<[string, (p: Slip) => number | string | null]> = [
      ["Employee no.", (p) => p.employee.employeeNo],
      ["Name", (p) => `${p.employee.lastName}, ${p.employee.firstName}`],
      ["Basic", (p) => centavosToPesos(p.basicCentavos)],
      ["Allowance / load / transpo", (p) => centavosToPesos(p.allowanceCentavos)],
      ["Overtime", (p) => centavosToPesos(p.overtimeCentavos)],
      ["SL/VL", (p) => centavosToPesos(p.leavePayCentavos)],
      ["Regular holiday", (p) => centavosToPesos(p.holidayPayCentavos)],
      ["Other earnings", (p) => centavosToPesos(p.otherEarningsCentavos)],
      ["Gross", (p) => centavosToPesos(p.grossCentavos)],
      ["SSS", (p) => centavosToPesos(p.sssEeCentavos)],
      ["PhilHealth", (p) => centavosToPesos(p.philhealthEeCentavos)],
      ["Pag-IBIG", (p) => centavosToPesos(p.pagibigEeCentavos)],
      ["Withholding tax", (p) => centavosToPesos(p.withholdingTaxCentavos)],
      ["Loans", (p) => centavosToPesos(p.loanDeductionsCentavos)],
      ["Other deductions", (p) => centavosToPesos(p.otherDeductionsCentavos)],
      ["Total deductions", (p) => centavosToPesos(p.totalDeductionsCentavos)],
      ["Net pay", (p) => centavosToPesos(p.netCentavos)],
      ["SSS ER + EC", (p) => centavosToPesos(p.sssErCentavos + p.sssEcCentavos)],
      ["PhilHealth ER", (p) => centavosToPesos(p.philhealthErCentavos)],
      ["Pag-IBIG ER", (p) => centavosToPesos(p.pagibigErCentavos)],
    ];
    ws.addRow([`Pinta payroll register · ${run.period.code} · ${run.mode} · ${run.status}`]);
    ws.addRow(cols.map(([h]) => h)).font = { bold: true };
    for (const p of run.payslips) ws.addRow(cols.map(([, f]) => f(p)));
    const first = 3;
    const last = 2 + run.payslips.length;
    const total = ws.addRow(cols.map((_, i) => (i === 1 ? "Total" : i < 2 ? null : { formula: `SUM(${ws.getColumn(i + 1).letter}${first}:${ws.getColumn(i + 1).letter}${last})` })));
    total.font = { bold: true };
    ws.columns.forEach((c, i) => {
      c.width = i === 1 ? 28 : 14;
      if (i >= 2) c.numFmt = "#,##0.00";
    });
    const buf = await wb.xlsx.writeBuffer();
    await audit({ actorId: user.id, action: "EXPORT", entity: "PayrollRun", entityId: id, after: { kind: "register" } });
    return new NextResponse(new Uint8Array(buf as ArrayBuffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Pinta payroll register ${run.period.code}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
