import "server-only";

import ExcelJS from "exceljs";

import { addDays, addMonths, isYmd, toManilaYmd } from "@/lib/dates";

import type { ReportDef, ReportFilters, ReportResult } from "./types";

/** Range from the query string; defaults to the last six months up to today (Manila). */
export function parseFilters(sp: Record<string, string | string[] | undefined>): ReportFilters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const today = toManilaYmd();
  let to = one("to");
  let from = one("from");
  if (!to || !isYmd(to)) to = today;
  if (!from || !isYmd(from)) from = `${addMonths(to, -5).slice(0, 7)}-01`;
  if (from > to) [from, to] = [to, from];
  const dept = one("dept");
  return { from, to, departmentId: dept && /^[a-z0-9]{10,40}$/i.test(dept) ? dept : undefined };
}

/** The previous Monday–Sunday week, for the weekly email. */
export function lastWeek(today = toManilaYmd()) {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const to = addDays(today, -(dow === 0 ? 7 : dow));
  return { from: addDays(to, -6), to };
}

export async function reportXlsx(def: ReportDef, f: ReportFilters, r: ReportResult): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Pinta";
  const ws = wb.addWorksheet(def.title.slice(0, 31));
  ws.addRow([`${def.title} · ${f.from} to ${f.to}`]).font = { bold: true, size: 13 };
  if (r.note) ws.addRow([r.note]);
  ws.addRow([]);
  ws.addRow(r.columns.map((c) => c.label)).font = { bold: true };
  for (const row of r.rows) {
    ws.addRow(
      r.columns.map((c) => {
        const v = row[c.key];
        if (v === null || v === undefined) return "";
        if (c.kind === "money" && typeof v === "number") return v / 100;
        if (c.kind === "percent" && typeof v === "number") return v / 100;
        return v;
      }),
    );
  }
  r.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = i === 0 ? 30 : 16;
    if (c.kind === "money") col.numFmt = '"₱"#,##0.00';
    if (c.kind === "percent") col.numFmt = "0.0%";
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
