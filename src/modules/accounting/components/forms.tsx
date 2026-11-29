"use client";

import { Check, Lock, LockOpen, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import type * as React from "react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { formatPHP } from "@/lib/money";

import {
  createBillAction,
  createInvoiceAction,
  decideExpenseAction,
  fileExpenseClaimAction,
  lockMonthAction,
  markRemittancePaidAction,
  postManualEntryAction,
  recordPaymentAction,
  reimburseExpenseAction,
  saveAccountAction,
  syncRemittancesAction,
  toggleAccountAction,
  unlockMonthAction,
  type ActionResult,
} from "../actions";

export const fieldCls =
  "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9";
const labelCls = "block space-y-1.5 text-sm font-medium";

export interface AccountOption {
  id: string;
  code: string;
  name: string;
  type: string;
  isCash: boolean;
}

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<ActionResult>, after?: () => void) =>
      start(async () => {
        const r = await fn();
        if (r.ok) {
          toast.success(r.message ?? "Done");
          after?.();
          router.refresh();
        } else toast.error(r.error ?? "Something went wrong.");
      }),
  };
}

/** A form that posts FormData to an action, keeps input on error and resets on success. */
function ActionForm({ action, children, className }: { action: (fd: FormData) => Promise<ActionResult>; children: React.ReactNode; className?: string }) {
  const { pending, run } = useAct();
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      className={className ?? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3"}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(() => action(fd), () => setKey((k) => k + 1));
      }}
    >
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
    </form>
  );
}

function AccountSelect({ name, label, accounts, filter }: { name: string; label: string; accounts: AccountOption[]; filter?: (a: AccountOption) => boolean }) {
  return (
    <label className={labelCls}>
      {label}
      <select name={name} className={fieldCls} required>
        {accounts.filter(filter ?? (() => true)).map((a) => (
          <option key={a.id} value={a.id}>
            {a.code} {a.name}
          </option>
        ))}
      </select>
    </label>
  );
}

// ── Manual journal entry ────────────────────────────────────────────────────

export function ManualEntryForm({ accounts, today }: { accounts: AccountOption[]; today: string }) {
  const { pending, run } = useAct();
  const blank = () => ({ accountId: accounts[0]?.id ?? "", debit: "", credit: "", description: "" });
  const [date, setDate] = useState(today);
  const [memo, setMemo] = useState("");
  const [lines, setLines] = useState([blank(), blank()]);
  const n = (v: string) => Math.round((Number(v) || 0) * 100);
  const dr = lines.reduce((s, l) => s + n(l.debit), 0);
  const cr = lines.reduce((s, l) => s + n(l.credit), 0);
  const balanced = dr === cr && dr > 0;
  const set = (i: number, k: string, v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
        <label className={labelCls}>
          Date
          <input type="date" className={fieldCls} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className={labelCls}>
          Memo
          <input className={fieldCls} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="What this entry is for" />
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-medium">Account</th>
              <th className="py-1 text-left font-medium">Description</th>
              <th className="py-1 text-right font-medium">Debit</th>
              <th className="py-1 text-right font-medium">Credit</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="py-1 pr-2">
                  <select aria-label={`Account, line ${i + 1}`} className={fieldCls} value={l.accountId} onChange={(e) => set(i, "accountId", e.target.value)}>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} {a.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-1 pr-2">
                  <input aria-label={`Description, line ${i + 1}`} className={fieldCls} value={l.description} onChange={(e) => set(i, "description", e.target.value)} />
                </td>
                <td className="py-1 pr-2">
                  <input aria-label={`Debit, line ${i + 1}`} inputMode="decimal" className={`${fieldCls} text-right`} value={l.debit} onChange={(e) => set(i, "debit", e.target.value)} />
                </td>
                <td className="py-1 pr-2">
                  <input aria-label={`Credit, line ${i + 1}`} inputMode="decimal" className={`${fieldCls} text-right`} value={l.credit} onChange={(e) => set(i, "credit", e.target.value)} />
                </td>
                <td>
                  {lines.length > 2 ? (
                    <Button size="icon" variant="ghost" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                      <Trash2 />
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-medium">
              <td colSpan={2} className="py-2">
                {balanced ? <span className="text-success">Balanced</span> : <span className="text-warning">Difference {formatPHP(Math.abs(dr - cr))}</span>}
              </td>
              <td className="py-2 text-right tabular-nums">{formatPHP(dr)}</td>
              <td className="py-2 text-right tabular-nums">{formatPHP(cr)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setLines((ls) => [...ls, blank()])}>
          <Plus data-icon="inline-start" /> Add line
        </Button>
        <Button
          disabled={!balanced || pending}
          onClick={() =>
            run(
              () => postManualEntryAction({ date, memo, lines: lines.filter((l) => n(l.debit) || n(l.credit)).map((l) => ({ ...l, debit: Number(l.debit) || 0, credit: Number(l.credit) || 0 })) }),
              () => {
                setMemo("");
                setLines([blank(), blank()]);
              },
            )
          }
        >
          Post entry
        </Button>
      </div>
    </div>
  );
}

// ── Invoices, bills, payments ───────────────────────────────────────────────

export function InvoiceForm({ customers, today }: { customers: Array<{ id: string; name: string }>; today: string }) {
  return (
    <ActionForm action={createInvoiceAction}>
      <label className={labelCls}>
        Customer
        <select name="customerId" className={fieldCls} required>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className={labelCls}>
        Invoice date
        <input name="date" type="date" defaultValue={today} className={fieldCls} required />
      </label>
      <label className={labelCls}>
        Due date
        <input name="dueDate" type="date" defaultValue={today} className={fieldCls} required />
      </label>
      <label className={labelCls}>
        Amount before VAT (₱)
        <input name="subtotal" inputMode="decimal" className={fieldCls} required />
      </label>
      <label className={labelCls}>
        VAT (₱)
        <input name="vat" inputMode="decimal" defaultValue="0" className={fieldCls} />
      </label>
      <label className={labelCls}>
        Memo
        <input name="memo" className={fieldCls} placeholder="e.g. Waterproofing, Bacoor site" />
      </label>
      <div className="sm:col-span-2 lg:col-span-3">
        <Button type="submit">Create invoice</Button>
      </div>
    </ActionForm>
  );
}

export function BillForm({ vendors, accounts, today }: { vendors: Array<{ id: string; name: string }>; accounts: AccountOption[]; today: string }) {
  return (
    <ActionForm action={createBillAction}>
      <label className={labelCls}>
        Supplier
        <select name="vendorId" className={fieldCls} defaultValue="">
          <option value="">New supplier…</option>
          {vendors.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <label className={labelCls}>
        New supplier name
        <input name="vendorName" className={fieldCls} placeholder="Only if not in the list" />
      </label>
      <label className={labelCls}>
        Supplier&apos;s bill no.
        <input name="number" className={fieldCls} required />
      </label>
      <label className={labelCls}>
        Bill date
        <input name="date" type="date" defaultValue={today} className={fieldCls} required />
      </label>
      <label className={labelCls}>
        Due date
        <input name="dueDate" type="date" defaultValue={today} className={fieldCls} required />
      </label>
      <AccountSelect name="expenseAccountId" label="Expense or inventory account" accounts={accounts} filter={(a) => a.type === "EXPENSE" || a.type === "ASSET"} />
      <label className={labelCls}>
        Amount before VAT (₱)
        <input name="subtotal" inputMode="decimal" className={fieldCls} required />
      </label>
      <label className={labelCls}>
        Input VAT (₱)
        <input name="vat" inputMode="decimal" defaultValue="0" className={fieldCls} />
      </label>
      <label className={labelCls}>
        Memo
        <input name="memo" className={fieldCls} />
      </label>
      <div className="sm:col-span-2 lg:col-span-3">
        <Button type="submit">Record bill</Button>
      </div>
    </ActionForm>
  );
}

export function PaymentForm({ kind, docId, open, cashAccounts, today, label }: { kind: "INVOICE" | "BILL"; docId: string; open: number; cashAccounts: AccountOption[]; today: string; label: string }) {
  return (
    <ActionForm action={recordPaymentAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="docId" value={docId} />
      <input type="hidden" name="date" value={today} />
      <label className="block space-y-1 text-xs font-medium">
        Amount for {label}
        <input name="amount" inputMode="decimal" defaultValue={(open / 100).toFixed(2)} className={`${fieldCls} w-32`} />
      </label>
      <label className="block space-y-1 text-xs font-medium">
        {kind === "INVOICE" ? "Into" : "From"}
        <select name="cashAccountId" className={`${fieldCls} w-44`}>
          {cashAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" size="sm" variant="outline">
        {kind === "INVOICE" ? "Record payment" : "Pay bill"}
      </Button>
    </ActionForm>
  );
}

// ── Expense claims ──────────────────────────────────────────────────────────

export const EXPENSE_CATEGORIES = ["Transportation", "Meals", "Materials", "Tools", "Office supplies", "Communication", "Other"];

export function ExpenseClaimForm({ today }: { today: string }) {
  return (
    <ActionForm action={fileExpenseClaimAction} className="grid gap-3 sm:grid-cols-2">
      <label className={labelCls}>
        Date
        <input name="date" type="date" defaultValue={today} max={today} className={fieldCls} required />
      </label>
      <label className={labelCls}>
        Category
        <select name="category" className={fieldCls}>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label className={`${labelCls} sm:col-span-2`}>
        What it was for
        <input name="description" className={fieldCls} required />
      </label>
      <label className={labelCls}>
        Amount (₱)
        <input name="amount" inputMode="decimal" className={fieldCls} required />
      </label>
      <label className={labelCls}>
        Reimburse through
        <select name="reimburseVia" className={fieldCls}>
          <option value="CASH">Cash</option>
          <option value="PAYROLL">Next payroll</option>
        </select>
      </label>
      <label className={`${labelCls} sm:col-span-2`}>
        Receipt (photo or PDF)
        <input name="receipt" type="file" accept="image/*,application/pdf" className="block text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5" />
      </label>
      <div className="sm:col-span-2">
        <Button type="submit">Send claim</Button>
      </div>
    </ActionForm>
  );
}

export function ExpenseDecision({ claimId, accounts, cashAccounts, status, who }: { claimId: string; accounts: AccountOption[]; cashAccounts: AccountOption[]; status: string; who: string }) {
  const { pending, run } = useAct();
  const [acct, setAcct] = useState(accounts.find((a) => a.type === "EXPENSE")?.id ?? "");
  const [cash, setCash] = useState(cashAccounts[0]?.id ?? "");
  if (status === "APPROVED")
    return (
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={`Pay ${who} from`} className={`${fieldCls} w-44`} value={cash} onChange={(e) => setCash(e.target.value)}>
          {cashAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => reimburseExpenseAction(claimId, cash))}>
          Mark reimbursed
        </Button>
      </div>
    );
  if (status !== "PENDING") return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label={`Expense account for ${who}`} className={`${fieldCls} w-52`} value={acct} onChange={(e) => setAcct(e.target.value)}>
        {accounts
          .filter((a) => a.type === "EXPENSE")
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.code} {a.name}
            </option>
          ))}
      </select>
      <Button size="sm" disabled={pending} onClick={() => run(() => decideExpenseAction(claimId, "APPROVED", acct, null))}>
        <Check data-icon="inline-start" /> Approve
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => {
          const note = prompt("Reason for rejecting (shown to the employee)");
          if (note) run(() => decideExpenseAction(claimId, "REJECTED", null, note));
        }}
      >
        <X data-icon="inline-start" /> Reject
      </Button>
    </div>
  );
}

// ── Remittances, periods, accounts ──────────────────────────────────────────

export function SyncRemittances({ month }: { month: string }) {
  const { pending, run } = useAct();
  return (
    <Button variant="outline" disabled={pending} onClick={() => run(() => syncRemittancesAction(month))}>
      <RefreshCw data-icon="inline-start" /> Update {month} from payroll
    </Button>
  );
}

export function RemittancePaidForm({ id, today, label }: { id: string; today: string; label: string }) {
  return (
    <ActionForm action={markRemittancePaidAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <label className="block space-y-1 text-xs font-medium">
        Paid on
        <input name="paidOn" type="date" defaultValue={today} className={`${fieldCls} w-40`} />
      </label>
      <label className="block space-y-1 text-xs font-medium">
        Reference no. for {label}
        <input name="reference" className={`${fieldCls} w-40`} required />
      </label>
      <label className="block space-y-1 text-xs font-medium">
        Proof
        <input name="proof" type="file" accept="image/*,application/pdf" className="block max-w-44 text-xs" />
      </label>
      <Button type="submit" size="sm" variant="outline">
        Mark paid
      </Button>
    </ActionForm>
  );
}

export function PeriodButton({ month, locked }: { month: string; locked: boolean }) {
  const { pending, run } = useAct();
  return locked ? (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() => {
        const reason = prompt(`Reason for reopening ${month}`);
        if (reason) run(() => unlockMonthAction(month, reason));
      }}
    >
      <LockOpen data-icon="inline-start" /> Reopen {month}
    </Button>
  ) : (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => confirm(`Close ${month}? Nothing can be posted to it until it is reopened.`) && run(() => lockMonthAction(month))}>
      <Lock data-icon="inline-start" /> Close {month}
    </Button>
  );
}

export function AccountForm() {
  return (
    <ActionForm action={saveAccountAction} className="grid gap-3 sm:grid-cols-[120px_1fr_160px_auto_auto] sm:items-end">
      <label className={labelCls}>
        Code
        <input name="code" className={fieldCls} required />
      </label>
      <label className={labelCls}>
        Account name
        <input name="name" className={fieldCls} required />
      </label>
      <label className={labelCls}>
        Type
        <select name="type" className={fieldCls}>
          {["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"].map((t) => (
            <option key={t} value={t}>
              {t.charAt(0) + t.slice(1).toLowerCase()}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="isCash" className="size-4" /> Cash or bank
      </label>
      <Button type="submit">Add account</Button>
    </ActionForm>
  );
}

export function ToggleAccount({ id, active, name }: { id: string; active: boolean; name: string }) {
  const { pending, run } = useAct();
  return (
    <Button size="sm" variant="ghost" disabled={pending} aria-label={`${active ? "Deactivate" : "Reactivate"} ${name}`} onClick={() => run(() => toggleAccountAction(id))}>
      {active ? "Deactivate" : "Reactivate"}
    </Button>
  );
}
