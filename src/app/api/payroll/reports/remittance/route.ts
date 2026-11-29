import ExcelJS from "exceljs";
import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { toManilaYmd } from "@/lib/dates";
import { centavosToPesos } from "@/lib/money";
import { monthlyRemittance } from "@/modules/payroll/service";

export async function GET(request: Request) {
  try {
    const { user } = await requirePermission("payroll.view");
    const raw = new URL(request.url).searchParams.get("month") ?? "";
    const month = /^\d{4}-\d{2}$/.test(raw) ? raw : toManilaYmd().slice(0, 7);
    const [y, m] = month.split("-").map(Number) as [number, number];
    const rows = await monthlyRemittance(y, m);
    const wb = new ExcelJS.Workbook();
    wb.creator = "Pinta";
    const ws = wb.addWorksheet(`Remittance ${month}`);
    ws.addRow(["Employee no.", "Name", "Gross", "SSS EE", "SSS ER", "EC", "PhilHealth EE", "PhilHealth ER", "Pag-IBIG EE", "Pag-IBIG ER", "Tax withheld"]).font = { bold: true };
    for (const r of rows) ws.addRow([r.employeeNo, r.name, ...[r.gross, r.sssEe, r.sssEr, r.sssEc, r.phEe, r.phEr, r.hdmfEe, r.hdmfEr, r.tax].map(centavosToPesos)]);
    ws.columns.forEach((c, i) => {
      c.width = i === 1 ? 28 : 14;
      if (i >= 2) c.numFmt = "#,##0.00";
    });
    const buf = await wb.xlsx.writeBuffer();
    await audit({ actorId: user.id, action: "EXPORT", entity: "PayrollReport", entityId: `remittance-${month}` });
    return new NextResponse(new Uint8Array(buf as ArrayBuffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Pinta remittance ${month}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
