import { FileSpreadsheet } from "lucide-react";
import type { Metadata } from "next";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/permissions";
import { toManilaYmd } from "@/lib/dates";
import { formatAmount } from "@/lib/money";
import { monthlyPayrollReport, monthlyRemittance } from "@/modules/payroll/service";

import { PayrollHeader } from "../payroll-nav";

export const metadata: Metadata = { title: "Payroll reports" };

export default async function PayrollReportsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireUser({ permission: "payroll.view", path: "/admin/payroll/reports" });
  const { month: raw } = await searchParams;
  const month = raw && /^\d{4}-\d{2}$/.test(raw) ? raw : toManilaYmd().slice(0, 7);
  const [y, m] = month.split("-").map(Number) as [number, number];
  const [rows, report] = await Promise.all([monthlyRemittance(y, m), monthlyPayrollReport(y, m)]);
  const mcols = [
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
  const sum = (k: keyof (typeof rows)[number]) => rows.reduce((s, r) => s + (r[k] as number), 0);
  const cols = [
    ["gross", "Gross"],
    ["sssEe", "SSS EE"],
    ["sssEr", "SSS ER"],
    ["sssEc", "EC"],
    ["phEe", "PhilHealth EE"],
    ["phEr", "PhilHealth ER"],
    ["hdmfEe", "Pag-IBIG EE"],
    ["hdmfEr", "Pag-IBIG ER"],
    ["tax", "Tax withheld"],
  ] as const;

  return (
    <div className="space-y-6">
      <PayrollHeader title="Payroll reports" description="Monthly contributions and tax for remittance (both cut-offs, current runs)." current="/admin/payroll/reports" />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle>Monthly remittance</CardTitle>
            <CardDescription>SSS, PhilHealth and Pag-IBIG employee and employer shares, and withholding tax.</CardDescription>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <form className="flex items-end gap-2">
              <label className="block space-y-1.5 text-sm font-medium">
                Month
                <input type="month" name="month" defaultValue={month} className="h-11 rounded-lg border border-input bg-transparent px-3 text-sm sm:h-9" />
              </label>
              <Button type="submit" variant="outline">
                Show
              </Button>
            </form>
            <Button variant="outline" render={<a href={`/api/payroll/reports/remittance?month=${month}`} download />}>
              <FileSpreadsheet data-icon="inline-start" /> Remittance (.xlsx)
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {rows.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  {cols.map(([k, l]) => (
                    <TableHead key={k} className="text-right whitespace-nowrap">
                      {l}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.name}>
                    <TableCell className="font-medium whitespace-nowrap">{r.name}</TableCell>
                    {cols.map(([k]) => (
                      <TableCell key={k} className="text-right tabular-nums">
                        {formatAmount(r[k])}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell className="font-semibold">Total</TableCell>
                  {cols.map(([k]) => (
                    <TableCell key={k} className="text-right font-semibold tabular-nums">
                      {formatAmount(sum(k))}
                    </TableCell>
                  ))}
                </TableRow>
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">No computed payroll for {month}.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle>Monthly payroll report</CardTitle>
            <CardDescription>Both cut-offs of {month}, in the same column order as the payroll workbook. Others = water, cash advance, tax and adjustments.</CardDescription>
          </div>
          <Button variant="outline" render={<a href={`/api/payroll/reports/monthly?month=${month}`} download />}>
            <FileSpreadsheet data-icon="inline-start" /> Monthly report (.xlsx)
          </Button>
        </CardHeader>
        <CardContent>
          {report.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  {mcols.map(([k, l]) => (
                    <TableHead key={k} className="text-right whitespace-nowrap">
                      {l}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.map((r) => (
                  <TableRow key={r.name}>
                    <TableCell className="font-medium whitespace-nowrap">{r.name}</TableCell>
                    {mcols.map(([k]) => (
                      <TableCell key={k} className="text-right tabular-nums">
                        {formatAmount(r[k])}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell className="font-semibold">Total</TableCell>
                  {mcols.map(([k]) => (
                    <TableCell key={k} className="text-right font-semibold tabular-nums">
                      {formatAmount(report.reduce((x, r) => x + r[k], 0))}
                    </TableCell>
                  ))}
                </TableRow>
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">No computed payroll for {month}.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
