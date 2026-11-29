import { Download, FileSpreadsheet, Printer, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { formatAmount, formatPHP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { AdjustmentForm, AttendanceGridTable, AttendanceImport, type GridPerson } from "@/modules/payroll/components/attendance-grid";
import { RemoveAdjustment, RunControls } from "@/modules/payroll/components/run-controls";
import { getRun, periodLabel } from "@/modules/payroll/queries";

export const metadata: Metadata = { title: "Payroll run" };

const TABS = [
  ["register", "Register"],
  ["attendance", "Attendance"],
  ["adjustments", "Adjustments"],
  ["warnings", "Warnings"],
] as const;

export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const { user } = await requireUser({ permission: "payroll.view", path: `/admin/payroll/runs/${id}` });
  const data = await getRun(id);
  if (!data) notFound();
  const { run, grid, people, previousNet, previousCode, computedBy, approvedBy } = data;
  const departments = [...new Set(run.payslips.map((p) => p.employee.department?.name).filter((x): x is string => Boolean(x)))].sort();
  const other = run.mode === "LEGACY" ? "compliant" : "legacy";
  const { tab: raw } = await searchParams;
  const tab = TABS.some(([k]) => k === raw) ? raw! : run.payslips.length ? "register" : "attendance";
  const editable = run.status === "DRAFT" || run.status === "COMPUTED";
  const warnings = (run.warnings ?? []) as Array<{ employeeId: string; name: string; message: string }>;
  const gridPeople: GridPerson[] = people.map((p) => ({ id: p.id, name: `${p.lastName}, ${p.firstName}`, employeeNo: p.employeeNo, basis: p.payProfile?.payBasis ?? "HOURLY" }));
  const half = run.period.half;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">
            <Link href="/admin/payroll" className="underline-offset-4 hover:underline">
              Payroll
            </Link>{" "}
            / {run.period.code}
          </p>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
            Cut-off {run.period.code} <StatusBadge status={run.status} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {periodLabel(run.period.code)} · paid {formatManila(run.period.payDate, "EEE, MMM d, yyyy")} · {run.mode === "LEGACY" ? "CPPMI workbook method" : "Compliant method"}
            {computedBy ? ` · computed by ${computedBy}` : ""}
            {approvedBy ? ` · approved by ${approvedBy}` : ""}
          </p>
          {!run.isCurrent ? <p className="text-sm text-warning">This is an older run; a newer run replaced it.</p> : null}
        </div>
        <RunControls runId={run.id} status={run.status} canApprove={can(user, "payroll.approve")} payDate={run.period.payDate.toISOString().slice(0, 10)} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ["People", String(run.headcount)],
          ["Gross pay", formatPHP(run.grossCentavos)],
          ["Deductions", formatPHP(run.deductionsCentavos)],
          ["Net pay", formatPHP(run.netCentavos)],
          ["Employer share", formatPHP(run.employerCentavos)],
        ].map(([k, v]) => (
          <Card key={k} size="sm">
            <CardContent>
              <p className="text-xs text-muted-foreground">{k}</p>
              <p className="text-lg font-semibold tabular-nums">{v}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <nav aria-label="Run sections" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map(([k, label]) => (
          <Link
            key={k}
            href={`?tab=${k}`}
            aria-current={k === tab ? "page" : undefined}
            className={cn("-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm whitespace-nowrap", k === tab ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
            {k === "warnings" && warnings.length ? <span className="ml-1.5 rounded-full bg-warning/15 px-1.5 text-xs text-warning">{warnings.length}</span> : null}
          </Link>
        ))}
      </nav>

      {tab === "attendance" ? (
        <Card>
          <CardHeader>
            <CardTitle>Attendance</CardTitle>
            <CardDescription>
              Built from timesheets. Edit a row and save it; edited rows survive a rebuild. Compute again after editing.
              {half === "A" ? " Cut-off A deducts Pag-IBIG, tax, cash advance and SSS loan." : " Cut-off B deducts SSS (on A+B gross), PhilHealth (on A+B basic), water and Pag-IBIG loan."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {editable && can(user, "payroll.run") ? <AttendanceImport runId={run.id} /> : null}
            <AttendanceGridTable runId={run.id} people={gridPeople} grid={grid} editable={editable && can(user, "payroll.run")} legacy={run.mode === "LEGACY"} />
          </CardContent>
        </Card>
      ) : tab === "adjustments" ? (
        <Card>
          <CardHeader>
            <CardTitle>Adjustments</CardTitle>
            <CardDescription>One-off earnings or deductions for this cut-off (back pay, corrections). Each needs a reason.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {editable && can(user, "payroll.run") ? <AdjustmentForm people={gridPeople} periodCode={run.period.code} /> : null}
            <AdjustmentsForPeriod code={run.period.code} runId={run.id} editable={editable} />
          </CardContent>
        </Card>
      ) : tab === "warnings" ? (
        <Card>
          <CardHeader>
            <CardTitle>Warnings</CardTitle>
            <CardDescription>Things to check before approving. They don&apos;t block the run.</CardDescription>
          </CardHeader>
          <CardContent>
            {warnings.length ? (
              <ul className="space-y-2">
                {warnings.map((w, i) => (
                  <li key={i} className="flex gap-2 text-sm">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                    <span>
                      <span className="font-medium">{w.name}:</span> {w.message}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No warnings.</p>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
        {run.payslips.length ? (
          <Card>
            <CardHeader>
              <CardTitle>Download payslips</CardTitle>
              <CardDescription>
                Print the pack at 100% (&ldquo;Actual size&rdquo;, no scaling) so each slip is 176 × 81 mm and fits the envelopes.
                {run.status === "DRAFT" || run.status === "COMPUTED" ? " Until the run is approved, slips carry a DRAFT watermark." : ""} Zero-pay slips are left out.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form action={`/api/payroll/runs/${run.id}/print-pack`} method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block space-y-1.5 text-sm font-medium">
                  File
                  <select name="output" className={selectCls} defaultValue="pack">
                    <option value="pack">Print pack (PDF)</option>
                    <option value="zip">One PDF per employee (ZIP)</option>
                    <option value="release">Release sheet (signatures)</option>
                    <option value="cash">Cash breakdown by bills</option>
                  </select>
                </label>
                <label className="block space-y-1.5 text-sm font-medium">
                  Employees
                  <select name="department" className={selectCls} defaultValue="">
                    <option value="">All departments</option>
                    {departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1.5 text-sm font-medium">
                  Sort
                  <select name="sort" className={selectCls} defaultValue="dept">
                    <option value="dept">Department, then surname</option>
                    <option value="name">Surname</option>
                  </select>
                </label>
                <label className="block space-y-1.5 text-sm font-medium">
                  Slips per page
                  <select name="perPage" className={selectCls} defaultValue="3">
                    <option value="3">3 (A4, cut in thirds)</option>
                    <option value="2">2</option>
                    <option value="1">1 (envelope-size paper)</option>
                  </select>
                </label>
                <label className="block space-y-1.5 text-sm font-medium">
                  Paper
                  <select name="paper" className={selectCls} defaultValue="A4">
                    <option value="A4">A4</option>
                    <option value="LETTER">Letter</option>
                    <option value="LEGAL">Legal</option>
                  </select>
                </label>
                <label className="flex min-h-11 items-center gap-2 text-sm sm:self-end">
                  <input type="checkbox" name="cash" value="1" className="size-4" /> Cash-paid only
                </label>
                <div className="sm:self-end">
                  <Button type="submit" variant="outline">
                    <Printer data-icon="inline-start" /> Download payslips
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        ) : null}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Payroll register</CardTitle>
              <CardDescription>{run.payslips.length ? "One row per payslip." : "Compute the run to see payslips."}</CardDescription>
            </div>
            {run.payslips.length ? (
              <Button variant="outline" render={<a href={`/api/payroll/runs/${run.id}/register`} download />}>
                <FileSpreadsheet data-icon="inline-start" /> Register (.xlsx)
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {run.payslips.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead className="text-right">Basic</TableHead>
                    <TableHead className="text-right">OT</TableHead>
                    <TableHead className="text-right">Gross</TableHead>
                    {half === "B" ? (
                      <>
                        <TableHead className="text-right">SSS</TableHead>
                        <TableHead className="text-right">PhilHealth</TableHead>
                      </>
                    ) : (
                      <>
                        <TableHead className="text-right">Pag-IBIG</TableHead>
                        <TableHead className="text-right">Tax</TableHead>
                      </>
                    )}
                    <TableHead className="text-right">Loans</TableHead>
                    <TableHead className="text-right">Deductions</TableHead>
                    <TableHead className="text-right">Net</TableHead>
                    <TableHead className="text-right whitespace-nowrap">{previousCode ? `vs ${previousCode}` : "Previous"}</TableHead>
                    <TableHead className="text-right whitespace-nowrap">If {other}</TableHead>
                    <TableHead>
                      <span className="sr-only">Payslip</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {run.payslips.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium whitespace-nowrap">
                        {p.employee.lastName}, {p.employee.firstName}
                        {p.warnings.length ? <TriangleAlert className="ml-1 inline size-3.5 text-warning" aria-label="Has warnings" /> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatAmount(p.basicCentavos)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatAmount(p.overtimeCentavos)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatAmount(p.grossCentavos)}</TableCell>
                      {half === "B" ? (
                        <>
                          <TableCell className="text-right tabular-nums">{formatAmount(p.sssEeCentavos)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatAmount(p.philhealthEeCentavos)}</TableCell>
                        </>
                      ) : (
                        <>
                          <TableCell className="text-right tabular-nums">{formatAmount(p.pagibigEeCentavos)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatAmount(p.withholdingTaxCentavos)}</TableCell>
                        </>
                      )}
                      <TableCell className="text-right tabular-nums">{formatAmount(p.loanDeductionsCentavos)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatAmount(p.totalDeductionsCentavos)}</TableCell>
                      <TableCell className={cn("text-right font-medium tabular-nums", p.netCentavos < 0 && "text-danger")}>{formatAmount(p.netCentavos)}</TableCell>
                      <Variance now={p.netCentavos} before={previousNet.get(p.employeeId)} />
                      <TableCell className="text-right text-xs tabular-nums text-muted-foreground">
                        {(() => {
                          const alt = (p.inputs as { altNet?: number } | null)?.altNet;
                          if (alt === undefined) return "—";
                          const d = alt - p.netCentavos;
                          return d === 0 ? "same" : `${d > 0 ? "+" : "−"}${formatAmount(Math.abs(d))}`;
                        })()}
                      </TableCell>
                      <TableCell>
                        <a className="inline-flex min-h-11 items-center gap-1 text-sm underline-offset-4 hover:underline" href={`/api/payroll/payslips/${p.id}/pdf`} download aria-label={`Payslip PDF for ${p.employee.lastName}, ${p.employee.firstName}`}>
                          <Download className="size-4" aria-hidden /> PDF
                        </a>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
          </CardContent>
        </Card>
        </div>
      )}
    </div>
  );
}

const selectCls = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9";

/** Net vs the previous cut-off; changes over 10% are highlighted. */
function Variance({ now, before }: { now: number; before: number | undefined }) {
  if (before === undefined) return <TableCell className="text-right text-xs text-muted-foreground">new</TableCell>;
  const d = now - before;
  const big = before !== 0 ? Math.abs(d) / Math.abs(before) > 0.1 : d !== 0;
  return (
    <TableCell className={cn("text-right text-xs tabular-nums", big ? "font-medium text-warning" : "text-muted-foreground")}>
      {d === 0 ? "same" : `${d > 0 ? "+" : "−"}${formatAmount(Math.abs(d))}`}
    </TableCell>
  );
}

async function AdjustmentsForPeriod({ code, runId, editable }: { code: string; runId: string; editable: boolean }) {
  const rows = await db.adjustment.findMany({ where: { OR: [{ runId }, { periodCode: code, runId: null }] }, orderBy: { createdAt: "desc" }, include: { employee: { select: { firstName: true, lastName: true } } } });
  if (!rows.length) return <p className="text-sm text-muted-foreground">No adjustments for this cut-off.</p>;
  return (
    <ul className="divide-y rounded-lg border">
      {rows.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
          <span>
            <span className="font-medium">
              {a.employee.lastName}, {a.employee.firstName}
            </span>{" "}
            · {a.label} · {a.kind === "EARNING" ? "+" : "−"}
            {formatPHP(a.amountCentavos)}
            <span className="block text-xs text-muted-foreground">{a.reason}</span>
          </span>
          {editable ? <RemoveAdjustment id={a.id} /> : null}
        </li>
      ))}
    </ul>
  );
}
