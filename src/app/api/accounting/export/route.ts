import ExcelJS from "exceljs";
import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { isYmd, toManilaYmd } from "@/lib/dates";
import { balanceSheet, generalLedger, incomeStatement, journalCsv, trialBalance, type AccountRef } from "@/modules/accounting/reports";
import { postedLines } from "@/modules/accounting/service";

const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const pesos = (c: number) => c / 100;

/** ?kind=journal (CSV) | tb | is | bs | gl (&account=) with from/to, as Excel. */
export async function GET(req: Request) {
  try {
    const { user } = await requirePermission("accounting.view");
    const q = new URL(req.url).searchParams;
    const today = toManilaYmd();
    const from = isYmd(q.get("from") ?? "") ? q.get("from")! : `${today.slice(0, 7)}-01`;
    const to = isYmd(q.get("to") ?? "") ? q.get("to")! : today;
    const kind = q.get("kind") ?? "tb";
    const accounts = (await db.ledgerAccount.findMany({ orderBy: { code: "asc" } })) as AccountRef[];
    await audit({ actorId: user.id, action: "EXPORT", entity: "Accounting", entityId: `${kind}:${from}:${to}` });

    if (kind === "journal") {
      const lines = await db.journalLine.findMany({
        where: { entry: { date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } } },
        include: { entry: true, account: true },
        orderBy: [{ entry: { date: "asc" } }, { entry: { number: "asc" } }],
      });
      const csv = journalCsv(lines.map((l) => ({ number: l.entry.number, date: l.entry.date.toISOString().slice(0, 10), memo: l.entry.memo, code: l.account.code, account: l.account.name, debit: l.debitCentavos, credit: l.creditCentavos })));
      return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="Pinta journal ${from} to ${to}.csv"`, "Cache-Control": "private, no-store" } });
    }

    const lines = await postedLines();
    const wb = new ExcelJS.Workbook();
    wb.creator = "Pinta";
    let title = "Trial balance";
    if (kind === "is") {
      title = "Income statement";
      const r = incomeStatement(accounts, lines, from, to);
      const ws = wb.addWorksheet(title);
      ws.addRow([`${title} ${from} to ${to}`]).font = { bold: true };
      ws.addRow(["Revenue"]).font = { bold: true };
      for (const a of r.revenue) ws.addRow([`${a.code} ${a.name}`, pesos(a.amount)]);
      ws.addRow(["Total revenue", pesos(r.totalRevenue)]).font = { bold: true };
      ws.addRow(["Expenses"]).font = { bold: true };
      for (const a of r.expenses) ws.addRow([`${a.code} ${a.name}`, pesos(a.amount)]);
      ws.addRow(["Total expenses", pesos(r.totalExpenses)]).font = { bold: true };
      ws.addRow(["Net income", pesos(r.netIncome)]).font = { bold: true };
    } else if (kind === "bs") {
      title = "Balance sheet";
      const r = balanceSheet(accounts, lines, to);
      const ws = wb.addWorksheet(title);
      ws.addRow([`${title} as of ${to}`]).font = { bold: true };
      for (const [name, rows, total] of [
        ["Assets", r.assets, r.totalAssets],
        ["Liabilities", r.liabilities, r.totalLiabilities],
        ["Equity", [...r.equity, { code: "", name: "Current earnings", amount: r.currentEarnings }], r.totalEquity],
      ] as const) {
        ws.addRow([name]).font = { bold: true };
        for (const a of rows) ws.addRow([`${a.code} ${a.name}`.trim(), pesos(a.amount)]);
        ws.addRow([`Total ${name.toLowerCase()}`, pesos(total)]).font = { bold: true };
      }
    } else if (kind === "gl") {
      const acct = accounts.find((a) => a.id === q.get("account")) ?? accounts[0]!;
      title = "General ledger";
      const r = generalLedger(acct, lines, from, to);
      const ws = wb.addWorksheet(title);
      ws.addRow([`${title} ${acct.code} ${acct.name}, ${from} to ${to}`]).font = { bold: true };
      ws.addRow(["Date", "Entry", "Memo", "Debit", "Credit", "Balance"]).font = { bold: true };
      ws.addRow(["", "", "Opening balance", null, null, pesos(r.opening)]);
      for (const l of r.rows) ws.addRow([l.date, l.entryNumber, l.memo, pesos(l.debit) || null, pesos(l.credit) || null, pesos(l.balance)]);
    } else {
      const r = trialBalance(accounts, lines, from, to);
      const ws = wb.addWorksheet(title);
      ws.addRow([`${title} ${from} to ${to}`]).font = { bold: true };
      ws.addRow(["Code", "Account", "Debit", "Credit"]).font = { bold: true };
      for (const a of r.rows) ws.addRow([a.code, a.name, pesos(a.debit) || null, pesos(a.credit) || null]);
      ws.addRow(["", "Total", pesos(r.total.debit), pesos(r.total.credit)]).font = { bold: true };
    }
    for (const ws of wb.worksheets)
      ws.columns.forEach((c, i) => {
        c.width = i === 0 || i === 2 ? 34 : 16;
        c.numFmt = "#,##0.00";
      });
    const buf = await wb.xlsx.writeBuffer();
    return new NextResponse(new Uint8Array(buf as ArrayBuffer), {
      headers: { "Content-Type": xlsx, "Content-Disposition": `attachment; filename="Pinta ${title.toLowerCase()} ${from} to ${to}.xlsx"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
