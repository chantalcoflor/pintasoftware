import ExcelJS from "exceljs";
import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, can, requirePermission } from "@/lib/auth/permissions";
import { centavosToPesos } from "@/lib/money";
import { listEmployees, type EmployeeTab } from "@/modules/hr/queries";

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Neutralise spreadsheet formula injection
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export async function GET(request: Request) {
  try {
    const { user } = await requirePermission(["hr.view", "hr.manage"]);
    const url = new URL(request.url);
    const tab = (url.searchParams.get("tab") ?? "all") as EmployeeTab;
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const department = url.searchParams.get("department") ?? "";
    const field = url.searchParams.get("field") ?? "";
    const format = url.searchParams.get("format") === "csv" ? "csv" : "xlsx";
    const salary = can(user, "hr.viewSalary");
    const rows = (await listEmployees(user, tab)).filter(
      (r) =>
        (!department || r.departmentId === department) &&
        (!field || (field === "yes" ? r.field : !r.field)) &&
        (!q ||
          `${r.name} ${r.employeeNo} ${r.position ?? ""} ${r.department}`
            .toLowerCase()
            .includes(q)),
    );
    const headers = [
      "Employee no.",
      "Name",
      "Position",
      "Department",
      "Status",
      "Date hired",
      "Tenure",
      "Probation end",
      "Supervisor",
      "Field crew",
      ...(salary ? ["Pay basis", "Rate (PHP)"] : []),
    ];
    const values = rows.map((r) => [
      r.employeeNo,
      r.name,
      r.position ?? "",
      r.department,
      r.status,
      r.dateHired,
      r.tenure,
      r.probationEnd ?? "",
      r.supervisor ?? "",
      r.field ? "Yes" : "No",
      ...(salary
        ? [r.payBasis ?? "", r.rateCentavos === null ? "" : centavosToPesos(r.rateCentavos)]
        : []),
    ]);
    await audit({
      actorId: user.id,
      action: "EXPORT",
      entity: "Employee",
      after: { format, tab, rows: rows.length, salary },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === "csv") {
      const body = [headers, ...values].map((r) => r.map(csvCell).join(",")).join("\r\n");
      return new NextResponse(`\uFEFF${body}`, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="pinta-employees-${stamp}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }
    const wb = new ExcelJS.Workbook();
    wb.creator = "Pinta";
    const ws = wb.addWorksheet("Employees");
    ws.addRow(headers).font = { bold: true };
    values.forEach((v) => ws.addRow(v));
    ws.columns.forEach((c) => (c.width = 18));
    ws.views = [{ state: "frozen", ySplit: 1 }];
    const buf = await wb.xlsx.writeBuffer();
    return new NextResponse(new Uint8Array(buf as ArrayBuffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="pinta-employees-${stamp}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof AuthError)
      return NextResponse.json({ error: { code: "forbidden" } }, { status: e.status });
    throw e;
  }
}
