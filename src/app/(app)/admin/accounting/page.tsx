import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { addDays, formatManila, isYmd, toManilaYmd } from "@/lib/dates";
import { formatAmount, formatPHP } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  AccountForm,
  BillForm,
  ExpenseDecision,
  InvoiceForm,
  ManualEntryForm,
  PaymentForm,
  PeriodButton,
  RemittancePaidForm,
  SyncRemittances,
  ToggleAccount,
  fieldCls,
  type AccountOption,
} from "@/modules/accounting/components/forms";
import { CashflowChart } from "@/modules/accounting/components/cashflow-chart";
import { aging, balanceSheet, generalLedger, incomeStatement, trialBalance } from "@/modules/accounting/reports";
import { REMITTANCE_AGENCIES, accounts as listAccounts, postedLines } from "@/modules/accounting/service";

export const metadata: Metadata = { title: "Accounting" };

const TABS = [
  ["overview", "Overview"],
  ["journal", "Journal"],
  ["invoices", "Invoices"],
  ["bills", "Bills"],
  ["expenses", "Expense claims"],
  ["remittances", "Remittances"],
  ["reports", "Reports"],
  ["accounts", "Chart of accounts"],
] as const;

type Search = { tab?: string; from?: string; to?: string; report?: string; account?: string; month?: string };

export default async function AccountingPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { user } = await requireUser({ permission: "accounting.view", path: "/admin/accounting" });
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "overview";
  const today = toManilaYmd();
  const from = sp.from && isYmd(sp.from) ? sp.from : `${today.slice(0, 7)}-01`;
  const to = sp.to && isYmd(sp.to) ? sp.to : today;
  const manage = can(user, "accounting.manage");
  const accounts = (await listAccounts()).map((a) => ({ ...a, type: a.type as string }));
  const active: AccountOption[] = accounts.filter((a) => a.isActive);
  const cash = active.filter((a) => a.isCash);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Accounting</h1>
        <p className="text-sm text-muted-foreground">A light general ledger: payroll, sales and expenses post themselves. CPPMI&apos;s BIR-registered books stay with the accountant; export from here.</p>
      </div>
      <nav aria-label="Accounting sections" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map(([k, label]) => (
          <Link
            key={k}
            href={`?tab=${k}`}
            aria-current={k === tab ? "page" : undefined}
            className={cn("-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm whitespace-nowrap", k === tab ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "overview" ? (
        <Overview today={today} accounts={accounts} />
      ) : tab === "journal" ? (
        <Journal manage={manage} accounts={active} today={today} from={from} to={to} />
      ) : tab === "invoices" ? (
        <Invoices manage={manage} cash={cash} today={today} />
      ) : tab === "bills" ? (
        <Bills manage={manage} accounts={active} cash={cash} today={today} />
      ) : tab === "expenses" ? (
        <Expenses manage={manage} accounts={active} cash={cash} />
      ) : tab === "remittances" ? (
        <Remittances manage={manage} today={today} month={sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : addMonthsYm(today.slice(0, 7), -1)} />
      ) : tab === "reports" ? (
        <Reports accounts={accounts} from={from} to={to} report={sp.report ?? "tb"} accountId={sp.account} />
      ) : (
        <Accounts manage={manage} accounts={accounts} today={today} />
      )}
    </div>
  );
}

function addMonthsYm(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function DateRange({ from, to, extra }: { from: string; to: string; extra?: Record<string, string> }) {
  return (
    <form className="flex flex-wrap items-end gap-2">
      {Object.entries(extra ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="block space-y-1.5 text-sm font-medium">
        From
        <input type="date" name="from" defaultValue={from} className={fieldCls} />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        To
        <input type="date" name="to" defaultValue={to} className={fieldCls} />
      </label>
      <Button type="submit" variant="outline">
        Show
      </Button>
    </form>
  );
}

async function Overview({ today, accounts }: { today: string; accounts: Array<{ id: string; code: string; name: string; type: string; isCash: boolean }> }) {
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const [lines, invoices, bills, pendingClaims, dueRemit] = await Promise.all([
    postedLines(),
    db.invoice.findMany({ where: { status: { in: ["OPEN", "PARTIALLY_PAID"] } } }),
    db.bill.findMany({ where: { status: { in: ["OPEN", "PARTIALLY_PAID"] } }, include: { vendor: { select: { name: true } } }, orderBy: { dueDate: "asc" } }),
    db.expenseClaim.count({ where: { status: "PENDING" } }),
    db.remittance.findMany({ where: { paidOn: null }, orderBy: { dueDate: "asc" }, take: 6 }),
  ]);
  const cashRows = accounts.filter((a) => a.isCash).map((a) => ({ ...a, balance: lines.filter((l) => l.accountId === a.id).reduce((s, l) => s + l.debit - l.credit, 0) }));
  const ar = aging(invoices.map((i) => ({ dueDate: i.dueDate.toISOString().slice(0, 10), open: i.totalCentavos - i.paidCentavos })), today);
  const weekEnd = addDays(today, 7);
  const apDue = bills.filter((b) => b.dueDate.toISOString().slice(0, 10) <= weekEnd);
  // Revenue vs expenses per month, and payroll cost, this year
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const months: Record<string, { month: string; revenue: number; expenses: number; payroll: number }> = {};
  for (const l of lines.filter((x) => x.date >= yearStart)) {
    const a = byId.get(l.accountId);
    if (!a) continue;
    const m = l.date.slice(0, 7);
    const row = (months[m] ??= { month: m, revenue: 0, expenses: 0, payroll: 0 });
    if (a.type === "REVENUE") row.revenue += l.credit - l.debit;
    if (a.type === "EXPENSE") row.expenses += l.debit - l.credit;
    if (a.type === "EXPENSE" && /^60[0-2]/.test(a.code)) row.payroll += l.debit - l.credit;
  }
  const chart = Object.values(months).sort((a, b) => a.month.localeCompare(b.month));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Cash position</CardTitle>
          <CardDescription>Per cash and bank account, from posted entries.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y text-sm">
            {cashRows.map((c) => (
              <li key={c.id} className="flex justify-between py-2">
                <span>{c.name}</span>
                <span className={cn("tabular-nums font-medium", c.balance < 0 && "text-danger")}>{formatPHP(c.balance)}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Receivables aging</CardTitle>
          <CardDescription>Open invoices by days past due.</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-5 gap-2 text-center text-sm">
          {(
            [
              ["Current", ar.current],
              ["1–30", ar.d1_30],
              ["31–60", ar.d31_60],
              ["61–90", ar.d61_90],
              ["90+", ar.d90],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-lg border p-2">
              <p className="text-xs text-muted-foreground">{k}</p>
              <p className="font-semibold tabular-nums">{formatAmount(v)}</p>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Payables due this week</CardTitle>
          <CardDescription>
            {pendingClaims ? `${pendingClaims} expense claim(s) waiting. ` : ""}
            <Link className="underline-offset-4 hover:underline" href="?tab=bills">
              All bills
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {apDue.length ? (
            <ul className="divide-y text-sm">
              {apDue.map((b) => (
                <li key={b.id} className="flex justify-between py-2">
                  <span>
                    {b.vendor.name} · {b.number} <span className="text-xs text-muted-foreground">due {formatManila(b.dueDate, "MMM d")}</span>
                  </span>
                  <span className="tabular-nums">{formatPHP(b.totalCentavos - b.paidCentavos)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing due this week.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Remittances due</CardTitle>
        </CardHeader>
        <CardContent>
          {dueRemit.length ? (
            <ul className="divide-y text-sm">
              {dueRemit.map((r) => (
                <li key={r.id} className="flex justify-between py-2">
                  <span>
                    {REMITTANCE_AGENCIES.find((a) => a.key === r.agency)?.label ?? r.agency} · {r.month}
                    <span className={cn("block text-xs", r.dueDate.toISOString().slice(0, 10) < today ? "text-danger" : "text-muted-foreground")}>due {formatManila(r.dueDate, "MMM d")}</span>
                  </span>
                  <span className="tabular-nums">{formatPHP(r.amountCentavos)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No unpaid remittances.</p>
          )}
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Revenue, expenses and payroll cost · {today.slice(0, 4)}</CardTitle>
        </CardHeader>
        <CardContent>{chart.length ? <CashflowChart data={chart} /> : <p className="text-sm text-muted-foreground">No postings this year yet.</p>}</CardContent>
      </Card>
    </div>
  );
}

async function Journal({ manage, accounts, today, from, to }: { manage: boolean; accounts: AccountOption[]; today: string; from: string; to: string }) {
  const entries = await db.journalEntry.findMany({
    where: { date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } },
    orderBy: [{ date: "desc" }, { number: "desc" }],
    take: 200,
    include: { lines: { include: { account: { select: { code: true, name: true } } } } },
  });
  return (
    <div className="space-y-4">
      {manage ? (
        <Card>
          <CardHeader>
            <CardTitle>New journal entry</CardTitle>
            <CardDescription>Debits must equal credits. Closed months reject the entry.</CardDescription>
          </CardHeader>
          <CardContent>
            <ManualEntryForm accounts={accounts} today={today} />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3">
          <CardTitle>Entries</CardTitle>
          <div className="flex flex-wrap items-end gap-2">
            <DateRange from={from} to={to} extra={{ tab: "journal" }} />
            <Button variant="outline" render={<a href={`/api/accounting/export?kind=journal&from=${from}&to=${to}`} download />}>
              <Download data-icon="inline-start" /> CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {entries.length ? (
            <ul className="space-y-3">
              {entries.map((e) => (
                <li key={e.id} className="rounded-lg border p-3 text-sm">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <span className="font-medium">{e.number}</span> · {formatManila(e.date, "MMM d, yyyy")} · {e.memo}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">{e.source.toLowerCase()}</span>
                      {e.status === "VOID" ? <StatusBadge status="VOID" tone="neutral" label="Reversed" /> : null}
                    </span>
                  </div>
                  <table className="w-full text-xs">
                    <tbody>
                      {e.lines.map((l) => (
                        <tr key={l.id}>
                          <td className={cn("py-0.5", l.creditCentavos ? "pl-6" : "")}>
                            {l.account.code} {l.account.name}
                            {l.description ? <span className="text-muted-foreground"> · {l.description}</span> : null}
                          </td>
                          <td className="w-28 text-right tabular-nums">{l.debitCentavos ? formatAmount(l.debitCentavos) : ""}</td>
                          <td className="w-28 text-right tabular-nums">{l.creditCentavos ? formatAmount(l.creditCentavos) : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No entries in this range.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

async function Invoices({ manage, cash, today }: { manage: boolean; cash: AccountOption[]; today: string }) {
  const [invoices, customers] = await Promise.all([
    db.invoice.findMany({ orderBy: { date: "desc" }, take: 100, include: { customer: { select: { name: true } } } }),
    db.customer.findMany({ where: { deletedAt: null, mergedIntoId: null }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }),
  ]);
  return (
    <div className="space-y-4">
      {manage ? (
        <Card>
          <CardHeader>
            <CardTitle>New invoice</CardTitle>
            <CardDescription>For application services and job orders. Posts to receivables, sales and output VAT.</CardDescription>
          </CardHeader>
          <CardContent>{customers.length ? <InvoiceForm customers={customers} today={today} /> : <p className="text-sm text-muted-foreground">Add a customer first (CRM, Stage 9).</p>}</CardContent>
        </Card>
      ) : null}
      <DocTable kind="INVOICE" cash={cash} today={today} manage={manage} rows={invoices.map((i) => ({ id: i.id, number: i.number, party: i.customer.name, date: i.date, due: i.dueDate, total: i.totalCentavos, paid: i.paidCentavos, status: i.status }))} />
    </div>
  );
}

async function Bills({ manage, accounts, cash, today }: { manage: boolean; accounts: AccountOption[]; cash: AccountOption[]; today: string }) {
  const [bills, vendors] = await Promise.all([
    db.bill.findMany({ orderBy: { dueDate: "asc" }, take: 100, include: { vendor: { select: { name: true } } } }),
    db.vendor.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <div className="space-y-4">
      {manage ? (
        <Card>
          <CardHeader>
            <CardTitle>New bill</CardTitle>
            <CardDescription>From a supplier. Posts to payables and input VAT.</CardDescription>
          </CardHeader>
          <CardContent>
            <BillForm vendors={vendors} accounts={accounts} today={today} />
          </CardContent>
        </Card>
      ) : null}
      <DocTable kind="BILL" cash={cash} today={today} manage={manage} rows={bills.map((b) => ({ id: b.id, number: b.number, party: b.vendor.name, date: b.date, due: b.dueDate, total: b.totalCentavos, paid: b.paidCentavos, status: b.status }))} />
    </div>
  );
}

function DocTable({ kind, rows, cash, today, manage }: { kind: "INVOICE" | "BILL"; rows: Array<{ id: string; number: string; party: string; date: Date; due: Date; total: number; paid: number; status: string }>; cash: AccountOption[]; today: string; manage: boolean }) {
  return (
    <Card>
      <CardContent className="pt-6">
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>No.</TableHead>
                <TableHead>{kind === "INVOICE" ? "Customer" : "Supplier"}</TableHead>
                <TableHead>Due</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Open</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>
                  <span className="sr-only">Payment</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.number}</TableCell>
                  <TableCell>{r.party}</TableCell>
                  <TableCell className={cn(r.due.toISOString().slice(0, 10) < today && r.paid < r.total && "text-danger")}>{formatManila(r.due, "MMM d, yyyy")}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatAmount(r.total)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatAmount(r.total - r.paid)}</TableCell>
                  <TableCell>
                    <StatusBadge status={r.status === "OPEN" ? "PENDING" : r.status} label={r.status === "OPEN" ? "Open" : undefined} />
                  </TableCell>
                  <TableCell>{manage && r.paid < r.total && cash.length ? <PaymentForm kind={kind} docId={r.id} open={r.total - r.paid} cashAccounts={cash} today={today} label={r.number} /> : null}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">None yet.</p>
        )}
      </CardContent>
    </Card>
  );
}

async function Expenses({ manage, accounts, cash }: { manage: boolean; accounts: AccountOption[]; cash: AccountOption[] }) {
  const claims = await db.expenseClaim.findMany({ orderBy: [{ status: "asc" }, { date: "desc" }], take: 100, include: { employee: { select: { firstName: true, lastName: true } } } });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Expense claims</CardTitle>
        <CardDescription>Employees file claims with a receipt under My expenses. Approving posts the expense; reimbursing pays it.</CardDescription>
      </CardHeader>
      <CardContent>
        {claims.length ? (
          <ul className="divide-y">
            {claims.map((c) => {
              const who = `${c.employee.lastName}, ${c.employee.firstName}`;
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-medium">
                      {who} · {formatPHP(c.amountCentavos)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatManila(c.date, "MMM d, yyyy")} · {c.category} · {c.description} · via {c.reimburseVia.toLowerCase()}
                      {c.receiptUploadId ? (
                        <>
                          {" · "}
                          <a className="underline underline-offset-2" href={`/api/files/${c.receiptUploadId}`}>
                            receipt
                          </a>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={c.status} />
                    {manage ? <ExpenseDecision claimId={c.id} accounts={accounts} cashAccounts={cash} status={c.status} who={who} /> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No claims yet.</p>
        )}
      </CardContent>
    </Card>
  );
}

async function Remittances({ manage, today, month }: { manage: boolean; today: string; month: string }) {
  const rows = await db.remittance.findMany({ orderBy: [{ month: "desc" }, { agency: "asc" }], take: 48 });
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3">
        <div>
          <CardTitle>Remittance tracker</CardTitle>
          <CardDescription>Amounts come from approved payroll (EE + ER). Due dates are on the company calendar for Admin. [CONFIRM] the deadlines with the accountant.</CardDescription>
        </div>
        {manage ? <SyncRemittances month={month} /> : null}
      </CardHeader>
      <CardContent>
        {rows.length ? (
          <ul className="divide-y">
            {rows.map((r) => {
              const label = `${REMITTANCE_AGENCIES.find((a) => a.key === r.agency)?.label ?? r.agency} ${r.month}`;
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-medium">{label}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatPHP(r.amountCentavos)} · due {formatManila(r.dueDate, "MMM d, yyyy")}
                      {r.paidOn ? ` · paid ${formatManila(r.paidOn, "MMM d")} · ref ${r.reference}` : ""}
                    </p>
                  </div>
                  {r.paidOn ? <StatusBadge status="PAID" /> : manage ? <RemittancePaidForm id={r.id} today={today} label={label} /> : <StatusBadge status="PENDING" label="Unpaid" />}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No remittances yet. Update a month from payroll to start.</p>
        )}
      </CardContent>
    </Card>
  );
}

async function Reports({ accounts, from, to, report, accountId }: { accounts: Array<{ id: string; code: string; name: string; type: string }>; from: string; to: string; report: string; accountId?: string }) {
  const lines = await postedLines();
  const refs = accounts.map((a) => ({ ...a, type: a.type as "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE" }));
  const REPORTS = [
    ["tb", "Trial balance"],
    ["is", "Income statement"],
    ["bs", "Balance sheet"],
    ["gl", "General ledger"],
  ] as const;
  const acct = refs.find((a) => a.id === accountId) ?? refs[0]!;
  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {REPORTS.map(([k, l]) => (
            <Button key={k} variant={k === report ? "default" : "outline"} size="sm" render={<Link href={`?tab=reports&report=${k}&from=${from}&to=${to}`} />}>
              {l}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <DateRange from={from} to={to} extra={{ tab: "reports", report, ...(report === "gl" ? { account: acct.id } : {}) }} />
          <Button variant="outline" render={<a href={`/api/accounting/export?kind=${report}&from=${from}&to=${to}${report === "gl" ? `&account=${acct.id}` : ""}`} download />}>
            <Download data-icon="inline-start" /> Excel
          </Button>
        </div>
        {report === "gl" ? (
          <form className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="tab" value="reports" />
            <input type="hidden" name="report" value="gl" />
            <input type="hidden" name="from" value={from} />
            <input type="hidden" name="to" value={to} />
            <label className="block space-y-1.5 text-sm font-medium">
              Account
              <select name="account" defaultValue={acct.id} className={fieldCls}>
                {refs.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} {a.name}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" variant="outline">
              Open
            </Button>
          </form>
        ) : null}
      </CardHeader>
      <CardContent>
        {report === "is" ? (
          <IncomeView data={incomeStatement(refs, lines, from, to)} />
        ) : report === "bs" ? (
          <BalanceView data={balanceSheet(refs, lines, to)} to={to} />
        ) : report === "gl" ? (
          <LedgerView data={generalLedger(acct, lines, from, to)} name={`${acct.code} ${acct.name}`} />
        ) : (
          <TrialView data={trialBalance(refs, lines, from, to)} />
        )}
      </CardContent>
    </Card>
  );
}

function TrialView({ data }: { data: ReturnType<typeof trialBalance> }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Account</TableHead>
          <TableHead className="text-right">Debit</TableHead>
          <TableHead className="text-right">Credit</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell>
              {r.code} {r.name}
            </TableCell>
            <TableCell className="text-right tabular-nums">{r.debit ? formatAmount(r.debit) : ""}</TableCell>
            <TableCell className="text-right tabular-nums">{r.credit ? formatAmount(r.credit) : ""}</TableCell>
          </TableRow>
        ))}
        <TableRow className="font-semibold">
          <TableCell>Total {data.balanced ? "" : "(out of balance)"}</TableCell>
          <TableCell className="text-right tabular-nums">{formatAmount(data.total.debit)}</TableCell>
          <TableCell className="text-right tabular-nums">{formatAmount(data.total.credit)}</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}

function Section({ title, rows, total }: { title: string; rows: Array<{ id: string; code: string; name: string; amount: number }>; total: number }) {
  return (
    <>
      <TableRow>
        <TableCell colSpan={2} className="pt-4 font-semibold">
          {title}
        </TableCell>
      </TableRow>
      {rows.map((r) => (
        <TableRow key={r.id}>
          <TableCell className="pl-6">
            {r.code} {r.name}
          </TableCell>
          <TableCell className="text-right tabular-nums">{formatAmount(r.amount)}</TableCell>
        </TableRow>
      ))}
      <TableRow className="font-medium">
        <TableCell>Total {title.toLowerCase()}</TableCell>
        <TableCell className="text-right tabular-nums">{formatAmount(total)}</TableCell>
      </TableRow>
    </>
  );
}

function IncomeView({ data }: { data: ReturnType<typeof incomeStatement> }) {
  return (
    <Table>
      <TableBody>
        <Section title="Revenue" rows={data.revenue} total={data.totalRevenue} />
        <Section title="Expenses" rows={data.expenses} total={data.totalExpenses} />
        <TableRow className="font-semibold">
          <TableCell>Net income</TableCell>
          <TableCell className={cn("text-right tabular-nums", data.netIncome < 0 && "text-danger")}>{formatAmount(data.netIncome)}</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}

function BalanceView({ data, to }: { data: ReturnType<typeof balanceSheet>; to: string }) {
  return (
    <Table>
      <TableBody>
        <Section title="Assets" rows={data.assets} total={data.totalAssets} />
        <Section title="Liabilities" rows={data.liabilities} total={data.totalLiabilities} />
        <Section title="Equity" rows={[...data.equity, { id: "ce", code: "", name: "Current earnings", amount: data.currentEarnings }]} total={data.totalEquity} />
        <TableRow className="font-semibold">
          <TableCell>
            Liabilities and equity as of {formatManila(to, "MMM d, yyyy")} {data.balanced ? "" : "(out of balance)"}
          </TableCell>
          <TableCell className="text-right tabular-nums">{formatAmount(data.totalLiabilities + data.totalEquity)}</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}

function LedgerView({ data, name }: { data: ReturnType<typeof generalLedger>; name: string }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Entry</TableHead>
          <TableHead className="text-right">Debit</TableHead>
          <TableHead className="text-right">Credit</TableHead>
          <TableHead className="text-right">Balance</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell colSpan={4} className="text-muted-foreground">
            {name}: opening balance
          </TableCell>
          <TableCell className="text-right tabular-nums">{formatAmount(data.opening)}</TableCell>
        </TableRow>
        {data.rows.map((r, i) => (
          <TableRow key={i}>
            <TableCell>{formatManila(r.date, "MMM d")}</TableCell>
            <TableCell>
              {r.entryNumber} <span className="text-xs text-muted-foreground">{r.memo}</span>
            </TableCell>
            <TableCell className="text-right tabular-nums">{r.debit ? formatAmount(r.debit) : ""}</TableCell>
            <TableCell className="text-right tabular-nums">{r.credit ? formatAmount(r.credit) : ""}</TableCell>
            <TableCell className="text-right tabular-nums">{formatAmount(r.balance)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

async function Accounts({ manage, accounts, today }: { manage: boolean; accounts: Array<{ id: string; code: string; name: string; type: string; isCash: boolean; isActive: boolean; systemKey: string | null }>; today: string }) {
  const locks = await db.accountingPeriodLock.findMany({ orderBy: { month: "desc" }, take: 12 });
  const months = [0, -1, -2, -3].map((n) => addMonthsYm(today.slice(0, 7), n));
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Period close</CardTitle>
          <CardDescription>A closed month rejects every new entry until it is reopened (both are audited).</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {months.map((m) => (manage ? <PeriodButton key={m} month={m} locked={locks.some((l) => l.month === m)} /> : null))}
          {locks.length ? <p className="w-full text-xs text-muted-foreground">Closed: {locks.map((l) => l.month).join(", ")}</p> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Chart of accounts</CardTitle>
          <CardDescription>Accounts marked &ldquo;auto&rdquo; receive automatic postings and stay active.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {manage ? <AccountForm /> : null}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((a) => (
                <TableRow key={a.id} className={cn(!a.isActive && "opacity-60")}>
                  <TableCell className="tabular-nums">{a.code}</TableCell>
                  <TableCell>
                    {a.name}
                    {a.systemKey ? <span className="ml-2 text-xs text-muted-foreground">auto</span> : null}
                    {a.isCash ? <span className="ml-2 text-xs text-muted-foreground">cash</span> : null}
                  </TableCell>
                  <TableCell>{a.type.charAt(0) + a.type.slice(1).toLowerCase()}</TableCell>
                  <TableCell>{manage && !(a.systemKey && a.isActive) ? <ToggleAccount id={a.id} active={a.isActive} name={a.name} /> : null}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
