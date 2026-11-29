import type { Metadata } from "next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { formatAmount, formatPHP } from "@/lib/money";
import { ThirteenthButton } from "@/modules/payroll/components/run-controls";
import { thirteenthPreview } from "@/modules/payroll/service";

import { PayrollHeader } from "../payroll-nav";

export const metadata: Metadata = { title: "13th month pay" };

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default async function ThirteenthPage() {
  const { user } = await requireUser({ permission: "payroll.view", path: "/admin/payroll/thirteenth" });
  const year = Number(toManilaYmd().slice(0, 4));
  const [latest, preview] = await Promise.all([db.thirteenthMonthRun.findFirst({ where: { year }, orderBy: { createdAt: "desc" } }), thirteenthPreview(year)]);
  const { window: w, months, rows } = preview;

  return (
    <div className="space-y-6">
      <PayrollHeader title="13th month pay" description="PD 851: one-twelfth of the basic salary earned in the year, due on or before December 24." current="/admin/payroll/thirteenth" />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>{year} preview</CardTitle>
            <CardDescription>
              Pay dates {formatManila(w.start, "MMM d, yyyy")} – {formatManila(w.end, "MMM d, yyyy")}. Basic = basic pay + SL/VL + regular holiday pay, not OT or
              allowances. Saving takes only approved runs.
              {latest ? ` Last saved ${formatManila(latest.createdAt, "MMM d, yyyy h:mm a")}: ${formatPHP(latest.totalCentavos)}.` : ""}
            </CardDescription>
          </div>
          {can(user, "payroll.run") ? <ThirteenthButton year={year} /> : null}
        </CardHeader>
        <CardContent>
          {rows.length ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    {months.map((m) => (
                      <TableHead key={m} className="text-right">
                        {MON[Number(m.slice(5)) - 1]}
                      </TableHead>
                    ))}
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">13th month</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.name}>
                      <TableCell className="font-medium whitespace-nowrap">{r.name}</TableCell>
                      {months.map((m) => (
                        <TableCell key={m} className="text-right text-xs tabular-nums">
                          {r.perMonth[m] ? formatAmount(r.perMonth[m]!) : "—"}
                        </TableCell>
                      ))}
                      <TableCell className="text-right tabular-nums">{formatAmount(r.total)}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{formatAmount(r.thirteenth)}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-semibold">Total</TableCell>
                    {months.map((m) => (
                      <TableCell key={m} />
                    ))}
                    <TableCell className="text-right font-semibold tabular-nums">{formatAmount(rows.reduce((x, r) => x + r.total, 0))}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{formatAmount(rows.reduce((x, r) => x + r.thirteenth, 0))}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No payroll in this window yet. Pinta only has the runs made in Pinta; [CONFIRM] whether to load the earlier months&apos; basic pay from the workbook.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
