import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { NewRunForm } from "@/modules/payroll/components/run-controls";
import { listPeriods, periodLabel } from "@/modules/payroll/queries";
import { currentCode } from "@/modules/payroll/service";

import { PayrollHeader } from "./payroll-nav";

export const metadata: Metadata = { title: "Payroll" };

/** The current cut-off, the next one and the previous eight. */
function recentCodes(now: string) {
  const out: string[] = [];
  let [y, m, h] = [Number(now.slice(0, 4)), Number(now.slice(5, 7)), now.slice(8) as "A" | "B"];
  // one ahead
  const next = h === "A" ? `${y}-${String(m).padStart(2, "0")}-B` : `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-A`;
  out.push(next);
  for (let i = 0; i < 9; i++) {
    out.push(`${y}-${String(m).padStart(2, "0")}-${h}`);
    if (h === "B") h = "A";
    else {
      h = "B";
      m -= 1;
      if (m === 0) {
        m = 12;
        y -= 1;
      }
    }
  }
  return out;
}

export default async function PayrollPage() {
  const { user } = await requireUser({ permission: "payroll.view", path: "/admin/payroll" });
  const now = currentCode();
  const [periods, mode] = await Promise.all([listPeriods(), db.setting.findUnique({ where: { key: "payroll.engineMode" } })]);
  const codes = recentCodes(now).map((code) => ({ code, label: `${code} (${periodLabel(code)})${code === now ? " · current" : ""}` }));

  return (
    <div className="space-y-6">
      <PayrollHeader title="Payroll" description="Semi-monthly runs: cut-off A (26th–10th, paid 15th) and B (11th–25th, paid 30th)." current="/admin/payroll" />
      {can(user, "payroll.run") ? (
        <Card>
          <CardHeader>
            <CardTitle>Start a payroll run</CardTitle>
            <CardDescription>Attendance comes from the approved timesheets; you can edit it before computing.</CardDescription>
          </CardHeader>
          <CardContent>
            <NewRunForm codes={codes} defaultCode={now} defaultMode={(mode?.value as string | undefined) ?? "COMPLIANT"} />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Cut-offs</CardTitle>
        </CardHeader>
        <CardContent>
          {periods.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payroll runs yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cut-off</TableHead>
                  <TableHead>Pay date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead className="text-right">People</TableHead>
                  <TableHead className="text-right">Net pay</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {periods.map((p) => {
                  const run = p.runs[0];
                  return (
                    <TableRow key={p.id}>
                      <TableCell>
                        {run ? (
                          <Link className="font-medium underline-offset-4 hover:underline" href={`/admin/payroll/runs/${run.id}`}>
                            {p.code}
                          </Link>
                        ) : (
                          p.code
                        )}
                        <span className="block text-xs text-muted-foreground">{periodLabel(p.code)}</span>
                      </TableCell>
                      <TableCell>{formatManila(p.payDate, "EEE, MMM d")}</TableCell>
                      <TableCell>
                        <StatusBadge status={run?.status ?? p.status} />
                      </TableCell>
                      <TableCell>{run ? (run.mode === "LEGACY" ? "Legacy" : "Compliant") : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{run?.headcount ?? 0}</TableCell>
                      <TableCell className="text-right tabular-nums">{run ? formatPHP(run.netCentavos) : "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
