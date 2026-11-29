import type { Metadata } from "next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { LoanEntryForm } from "@/modules/payroll/components/attendance-grid";
import { loanBalances } from "@/modules/payroll/service";

import { PayrollHeader } from "../payroll-nav";

export const metadata: Metadata = { title: "Loans and cash advances" };

const TYPES = [
  ["CASH_ADVANCE", "Cash advance"],
  ["SSS_LOAN", "SSS loan"],
  ["PAGIBIG_LOAN", "Pag-IBIG loan"],
  ["COMPANY_LOAN", "Company loan"],
] as const;

export default async function LoansPage() {
  const { user } = await requireUser({ permission: "payroll.view", path: "/admin/payroll/loans" });
  const people = await db.employee.findMany({
    where: { payProfile: { isNot: null }, status: { notIn: ["RESIGNED", "TERMINATED", "RETIRED"] } },
    select: { id: true, employeeNo: true, firstName: true, lastName: true, payProfile: { select: { payBasis: true } } },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  const balances = await loanBalances(people.map((p) => p.id));
  const recent = await db.loanLedgerEntry.findMany({
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 30,
    include: { employee: { select: { firstName: true, lastName: true } } },
  });
  const withBalance = people.filter((p) => TYPES.some(([t]) => (balances.get(`${p.id}:${t}`)?.balance ?? 0) !== 0));

  return (
    <div className="space-y-6">
      <PayrollHeader title="Loans and cash advances" description="Every loan is a ledger. Payroll deducts the instalment and stops at the balance." current="/admin/payroll/loans" />
      <Card>
        <CardHeader>
          <CardTitle>Balances</CardTitle>
          <CardDescription>Opening balances came from the Salary Loan sheet (after the June 30, 2026 pay).</CardDescription>
        </CardHeader>
        <CardContent>
          {withBalance.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  {TYPES.map(([t, label]) => (
                    <TableHead key={t} className="text-right">
                      {label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {withBalance.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      {p.lastName}, {p.firstName}
                    </TableCell>
                    {TYPES.map(([t]) => {
                      const b = balances.get(`${p.id}:${t}`);
                      return (
                        <TableCell key={t} className="text-right tabular-nums">
                          {b && b.balance ? (
                            <>
                              {formatPHP(b.balance)}
                              {b.instalment ? <span className="block text-xs text-muted-foreground">{formatPHP(b.instalment)} / cut-off</span> : null}
                            </>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">No open loans.</p>
          )}
        </CardContent>
      </Card>
      {can(user, "payroll.run") ? (
        <Card>
          <CardHeader>
            <CardTitle>Add a ledger entry</CardTitle>
            <CardDescription>New cash advances, additional loans or corrections. Every entry is audited.</CardDescription>
          </CardHeader>
          <CardContent>
            <LoanEntryForm people={people.map((p) => ({ id: p.id, name: `${p.lastName}, ${p.firstName}`, employeeNo: p.employeeNo, basis: p.payProfile?.payBasis ?? "HOURLY" }))} today={toManilaYmd()} />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Recent entries</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y text-sm">
            {recent.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">
                    {e.employee.lastName}, {e.employee.firstName}
                  </span>{" "}
                  · {TYPES.find(([t]) => t === e.type)?.[1]} · {e.kind.toLowerCase()}
                  {e.note ? <span className="block text-xs text-muted-foreground">{e.note}</span> : null}
                </span>
                <span className="tabular-nums">
                  {e.kind === "DEDUCTION" ? "−" : ""}
                  {formatPHP(e.amountCentavos)} <span className="text-xs text-muted-foreground">{formatManila(e.date, "MMM d, yyyy")}</span>
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
