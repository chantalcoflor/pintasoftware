import type { Metadata } from "next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { SettingSelect } from "@/modules/payroll/components/run-controls";

import { PayrollHeader } from "../payroll-nav";

export const metadata: Metadata = { title: "Payroll settings" };

const DAY_LABEL: Record<string, string> = {
  ORDINARY: "Ordinary day",
  REST_DAY: "Rest day",
  SPECIAL: "Special non-working day",
  SPECIAL_REST_DAY: "Special day on a rest day",
  REGULAR_HOLIDAY: "Regular holiday",
  REGULAR_HOLIDAY_REST_DAY: "Regular holiday on a rest day",
  DOUBLE_HOLIDAY: "Double holiday",
  DOUBLE_HOLIDAY_REST_DAY: "Double holiday on a rest day",
  SPECIAL_WORKING: "Special working day",
};

export default async function PayrollSettingsPage() {
  const { user } = await requireUser({ permission: "payroll.view", path: "/admin/payroll/settings" });
  const [settings, contrib, tax, prem, wages] = await Promise.all([
    db.setting.findMany({ where: { key: { startsWith: "payroll." } } }),
    db.contributionTable.findMany({ orderBy: [{ agency: "asc" }, { effectiveFrom: "desc" }] }),
    db.taxTable.findMany({ orderBy: [{ frequency: "asc" }, { effectiveFrom: "desc" }] }),
    db.premiumRule.findMany({ orderBy: [{ dayType: "asc" }, { workType: "asc" }] }),
    db.minimumWage.findMany({ orderBy: { effectiveFrom: "desc" } }),
  ]);
  const get = (k: string, d: string) => String(settings.find((s) => s.key === k)?.value ?? d);
  const editable = can(user, "payroll.approve");
  const premByDay = new Map<string, Record<string, number>>();
  for (const p of prem) premByDay.set(p.dayType, { ...(premByDay.get(p.dayType) ?? {}), [p.workType]: p.multiplierBps });

  return (
    <div className="space-y-6">
      <PayrollHeader title="Payroll settings" description="Rates live in versioned tables with an effective date; formulas never hard-code them." current="/admin/payroll/settings" />
      <Card>
        <CardHeader>
          <CardTitle>Method</CardTitle>
          <CardDescription>
            Compliant follows DOLE and BIR. The CPPMI workbook method reproduces the June 2026 spreadsheet (PhilHealth 4.5% ÷ 2 without floor or
            ceiling, flat 125% OT, typed tax) for comparison during the switch-over.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {editable ? (
            <>
              <SettingSelect
                settingKey="payroll.engineMode"
                label="Default method for new runs"
                value={get("payroll.engineMode", "COMPLIANT")}
                options={[
                  { value: "COMPLIANT", label: "Compliant (DOLE / BIR)" },
                  { value: "LEGACY", label: "CPPMI workbook (legacy)" },
                ]}
              />
              <SettingSelect
                settingKey="payroll.withholdingMethod"
                label="Withholding tax (compliant)"
                value={get("payroll.withholdingMethod", "PER_CUTOFF")}
                options={[
                  { value: "PER_CUTOFF", label: "Semi-monthly table, each cut-off" },
                  { value: "MONTHLY_IN_B", label: "Monthly table, all in cut-off B" },
                ]}
              />
              <SettingSelect
                settingKey="payroll.thirteenthWindow"
                label="13th month window"
                value={get("payroll.thirteenthWindow", "DEC_NOV")}
                options={[
                  { value: "DEC_NOV", label: "December to November (CPPMI today)" },
                  { value: "CALENDAR", label: "January to December" },
                ]}
              />
              <SettingSelect
                settingKey="payroll.requireSecondApprover"
                label="Approval"
                value={get("payroll.requireSecondApprover", "false")}
                options={[
                  { value: "false", label: "One approver is enough" },
                  { value: "true", label: "Approver must differ from who computed" },
                ]}
              />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Only payroll approvers can change these.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contribution tables</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Agency</TableHead>
                <TableHead>Effective</TableHead>
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Rows</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {contrib.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.agency === "PAGIBIG" ? "Pag-IBIG" : c.agency === "PHILHEALTH" ? "PhilHealth" : "SSS"}</TableCell>
                  <TableCell>{formatManila(c.effectiveFrom, "MMM d, yyyy")}</TableCell>
                  <TableCell className="text-muted-foreground">{c.source}</TableCell>
                  <TableCell className="text-right tabular-nums">{Array.isArray(c.brackets) ? c.brackets.length : 1}</TableCell>
                </TableRow>
              ))}
              {tax.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">BIR {t.frequency.toLowerCase().replace("_", "-")}</TableCell>
                  <TableCell>{formatManila(t.effectiveFrom, "MMM d, yyyy")}</TableCell>
                  <TableCell className="text-muted-foreground">{t.source}</TableCell>
                  <TableCell className="text-right tabular-nums">{Array.isArray(t.brackets) ? t.brackets.length : 1}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Holiday and overtime premiums</CardTitle>
          <CardDescription>Percent of the hourly rate (DOLE Handbook on Workers&apos; Statutory Monetary Benefits).</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead>
                <TableHead className="text-right">Worked</TableHead>
                <TableHead className="text-right">Overtime</TableHead>
                <TableHead className="text-right">Not worked</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...premByDay.entries()].map(([day, r]) => (
                <TableRow key={day}>
                  <TableCell>{DAY_LABEL[day] ?? day}</TableCell>
                  <TableCell className="text-right tabular-nums">{(r.REGULAR ?? 0) / 100}%</TableCell>
                  <TableCell className="text-right tabular-nums">{(r.OVERTIME ?? 0) / 100}%</TableCell>
                  <TableCell className="text-right tabular-nums">{(r.UNWORKED ?? 0) / 100}%</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Minimum wage</CardTitle>
        </CardHeader>
        <CardContent>
          {wages.length ? (
            <ul className="text-sm">
              {wages.map((w) => (
                <li key={w.id}>
                  {w.region} {w.localityClass}: {(w.dailyCentavos / 100).toLocaleString("en-PH", { style: "currency", currency: "PHP" })}/day · {w.wageOrder} ·{" "}
                  {formatManila(w.effectiveFrom, "MMM d, yyyy")}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">[CONFIRM] Region IV-A wage order for Naic, Cavite isn&apos;t loaded yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
