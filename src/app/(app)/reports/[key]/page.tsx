import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatPHP } from "@/lib/money";
import type { WeeklySub } from "@/modules/reports/actions";
import { ReportChart } from "@/modules/reports/components/report-chart";
import { WeeklyToggle } from "@/modules/reports/components/weekly-toggle";
import { reportFor } from "@/modules/reports/registry";
import { parseFilters } from "@/modules/reports/run";
import { GROUP_LABEL, type ReportColumn } from "@/modules/reports/types";

export const metadata: Metadata = { title: "Report" };

const field = "h-11 rounded-lg border border-input bg-background px-3 text-sm";

function cell(c: ReportColumn, v: string | number | null | undefined) {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number") {
    if (c.kind === "money") return formatPHP(v);
    if (c.kind === "percent") return `${v.toLocaleString("en-PH")}%`;
    return v.toLocaleString("en-PH");
  }
  return v;
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { key } = await params;
  const { user } = await requireUser({ permission: "reports.view", path: `/reports/${key}` });
  const def = reportFor(key);
  if (!def || !user.permissions.has(def.permission)) notFound();
  const f = parseFilters(await searchParams);
  const [result, depts, subs] = await Promise.all([
    def.run(f),
    def.byDepartment ? db.department.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    db.setting.findUnique({ where: { key: "reports.weekly" } }),
  ]);
  const weekly = (Array.isArray(subs?.value) ? (subs.value as unknown as WeeklySub[]) : []).some((s) => s.userId === user.id && s.key === key);
  const qs = new URLSearchParams({ from: f.from, to: f.to, ...(f.departmentId ? { dept: f.departmentId } : {}) }).toString();
  const numeric = (c: ReportColumn) => c.kind === "money" || c.kind === "number" || c.kind === "percent";
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            <Link href="/reports" className="hover:underline">
              Reports
            </Link>{" "}
            · {GROUP_LABEL[def.group]}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">{def.title}</h1>
          <p className="text-sm text-muted-foreground">{def.description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className={buttonVariants({ variant: "outline" })} href={`/api/reports/${key}?${qs}`}>
            <Download data-icon="inline-start" /> Excel
          </a>
          <WeeklyToggle reportKey={key} on={weekly} departmentId={f.departmentId} />
        </div>
      </div>
      <form className="flex flex-wrap items-end gap-2" aria-label="Report filters">
        <label className="grid gap-1 text-xs text-muted-foreground">
          From
          <input type="date" name="from" defaultValue={f.from} className={field} />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          To
          <input type="date" name="to" defaultValue={f.to} className={field} />
        </label>
        {def.byDepartment ? (
          <label className="grid gap-1 text-xs text-muted-foreground">
            Department
            <select name="dept" defaultValue={f.departmentId ?? ""} className={field}>
              <option value="">All departments</option>
              {depts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          Apply
        </button>
      </form>
      {result.note ? <p className="text-sm font-medium">{result.note}</p> : null}
      <Card>
        <CardContent className="space-y-4">
          {result.chart && result.rows.length ? <ReportChart chart={result.chart} rows={result.rows} title={def.title} /> : null}
          {result.rows.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  {result.columns.map((c) => (
                    <TableHead key={c.key} className={numeric(c) ? "text-right" : undefined}>
                      {c.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rows.map((r, i) => (
                  <TableRow key={i}>
                    {result.columns.map((c) => (
                      <TableCell key={c.key} className={numeric(c) ? "text-right tabular-nums" : undefined}>
                        {cell(c, r[c.key])}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">No data for these dates.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
