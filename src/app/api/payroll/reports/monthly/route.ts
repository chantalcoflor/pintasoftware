import ExcelJS from "exceljs";
import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { toManilaYmd } from "@/lib/dates";
import { centavosToPesos } from "@/lib/money";
import { monthlyPayrollReport } from "@/modules/payroll/service";

/** Monthly Payroll Report in the workbook's column order. */
const MONTHLY_COLS = [
  ["basic", "Basic"],
  ["sil", "SIL"],
  ["holiday", "Reg holiday"],
  ["allowance", "Allowance"],
  ["overtime", "Overtime"],
  ["gross", "Gross"],
  ["sss", "SSS"],
  ["philhealth", "PhilHealth"],
  ["pagibig", "Pag-IBIG"],
  ["sssLoan", "SSS loan"],
  ["pagibigLoan", "Pag-IBIG loan"],
  ["others", "Others"],
  ["net", "Net"],
  ["loanBalance", "Loan balance"],
] as const;

export async function GET(request: Request) {
  try {
    const { user } = await requirePermission("payroll.view");
    const raw = new URL(request.url).searchParams.get("month") ?? "";
    const month = /^\d{4}-\d{2}$/.test(raw) ? raw : toManilaYmd().slice(0, 7);
    const [y, m] = month.split("-").map(Number) as [number, number];
    const rows = await monthlyPayrollReport(y, m);
    const wb = new ExcelJS.Workbook();
    wb.creator = "Pinta";
    const ws = wb.addWorksheet(`Payroll ${month}`);
    ws.addRow([`Monthly payroll report · ${month}`]).font = { bold: true };
    ws.addRow(["Employee no.", "Name", ...MONTHLY_COLS.map(([, l]) => l)]).font = { bold: true };
    for (const r of rows) ws.addRow([r.employeeNo, r.name, ...MONTHLY_COLS.map(([k]) => centavosToPesos(r[k]))]);
    const tot = ws.addRow([null, "Total", ...MONTHLY_COLS.map(([k]) => centavosToPesos(rows.reduce((x, r) => x + r[k], 0)))]);
    tot.font = { bold: true };
    ws.columns.forEach((c, i) => {
      c.width = i === 1 ? 28 : 13;
      if (i >= 2) c.numFmt = "#,##0.00";
    });
    const buf = await wb.xlsx.writeBuffer();
    await audit({ actorId: user.id, action: "EXPORT", entity: "PayrollReport", entityId: `monthly-${month}` });
    return new NextResponse(new Uint8Array(buf as ArrayBuffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Pinta monthly payroll ${month}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
