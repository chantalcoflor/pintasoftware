import "server-only";

import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { toManilaYmd, type Ymd } from "@/lib/dates";
import type { Prisma } from "@/generated/prisma/client";

import {
  billEntered,
  billPaid,
  expenseApproved,
  expenseReimbursed,
  invoiceIssued,
  normalize,
  paymentReceived,
  payrollAccrual,
  payrollPayment,
  type DraftLine,
  type PayrollTotals,
} from "./journal";
import { remittanceDue, type PostedLine } from "./reports";

export class AccountingError extends Error {}

/** Interactive transactions post several rows; the default 5 s is too tight on small servers. */
const TX = { timeout: 30_000, maxWait: 10_000 };

type Tx = Prisma.TransactionClient;
const date = (d: Ymd) => new Date(`${d}T00:00:00Z`);
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

// ── Posting ─────────────────────────────────────────────────────────────────

export async function isLocked(day: Ymd, tx: Tx | typeof db = db) {
  return Boolean(await tx.accountingPeriodLock.findUnique({ where: { month: day.slice(0, 7) } }));
}

async function nextNumber(tx: Tx, day: Ymd) {
  const prefix = `JE-${day.slice(0, 4)}-`;
  const last = await tx.journalEntry.findFirst({ where: { number: { startsWith: prefix } }, orderBy: { number: "desc" }, select: { number: true } });
  const n = last ? Number(last.number.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(n).padStart(5, "0")}`;
}

/**
 * Post a balanced entry. Accounts by systemKey or "id:<accountId>". Locked months reject
 * the post. Pass `tx` to post inside the caller's transaction (auto-postings).
 */
export async function postEntry(
  input: { date: Ymd; memo: string; source: "PAYROLL" | "SALES" | "PURCHASE" | "MANUAL" | "EXPENSE" | "PAYMENT"; sourceId?: string | null; lines: DraftLine[] },
  actorId: string | null,
  tx?: Tx,
) {
  const run = async (t: Tx) => {
    if (await isLocked(input.date, t)) throw new AccountingError(`${input.date.slice(0, 7)} is closed. Reopen the month to post to it.`);
    const lines = normalize(input.lines);
    const keys = [...new Set(lines.map((l) => l.account).filter((a) => !a.startsWith("id:")))];
    const ids = lines.map((l) => l.account).filter((a) => a.startsWith("id:")).map((a) => a.slice(3));
    const accounts = await t.ledgerAccount.findMany({ where: { OR: [{ systemKey: { in: keys } }, { id: { in: ids } }] } });
    const resolve = (a: string) => {
      const acc = a.startsWith("id:") ? accounts.find((x) => x.id === a.slice(3)) : accounts.find((x) => x.systemKey === a);
      if (!acc) throw new AccountingError(`No ledger account for ${a}. Check the chart of accounts.`);
      if (!acc.isActive) throw new AccountingError(`${acc.code} ${acc.name} is inactive.`);
      return acc.id;
    };
    const entry = await t.journalEntry.create({
      data: {
        number: await nextNumber(t, input.date),
        date: date(input.date),
        memo: input.memo,
        source: input.source,
        sourceId: input.sourceId ?? null,
        postedById: actorId,
        lines: { create: lines.map((l) => ({ accountId: resolve(l.account), debitCentavos: l.debit, creditCentavos: l.credit, description: l.description ?? null })) },
      },
    });
    await audit({ actorId, action: "CREATE", entity: "JournalEntry", entityId: entry.id, after: { number: entry.number, memo: input.memo, source: input.source, sourceId: input.sourceId, lines } }, t);
    return entry;
  };
  return tx ? run(tx) : db.$transaction(run, TX);
}

/** Void the posted entries of a source (e.g. a payroll run sent back), by a reversing entry. */
export async function reverseSource(source: "PAYROLL" | "SALES" | "PURCHASE" | "EXPENSE" | "PAYMENT", sourceId: string, memo: string, actorId: string | null, tx: Tx) {
  const entries = await tx.journalEntry.findMany({ where: { source, sourceId, status: "POSTED" }, include: { lines: true } });
  for (const e of entries) {
    const today = toManilaYmd();
    await postEntry(
      {
        date: (await isLocked(ymdOf(e.date), tx)) ? today : ymdOf(e.date),
        memo: `Reversal of ${e.number}: ${memo}`,
        source,
        sourceId: `${sourceId}:reversal`,
        lines: e.lines.map((l) => ({ account: `id:${l.accountId}` as const, debit: l.creditCentavos, credit: l.debitCentavos, description: l.description ?? undefined })),
      },
      actorId,
      tx,
    );
    await tx.journalEntry.update({ where: { id: e.id }, data: { status: "VOID" } });
  }
}

// ── Payroll auto-postings ───────────────────────────────────────────────────

async function payrollTotals(runId: string, tx: Tx) {
  const slips = await tx.payslip.findMany({ where: { runId }, include: { employee: { select: { payProfile: { select: { payMethod: true } } } } } });
  const t: PayrollTotals = { gross: 0, net: 0, sssEe: 0, sssEr: 0, philhealthEe: 0, philhealthEr: 0, pagibigEe: 0, pagibigEr: 0, tax: 0, sssLoan: 0, pagibigLoan: 0, cashAdvance: 0, otherDeductions: 0, carryIn: 0, negativeNet: 0, carryOut: 0 };
  let cashNet = 0;
  let bankNet = 0;
  let advancesReleased = 0;
  for (const s of slips) {
    const lines = s.lines as unknown as Array<{ code: string; amount: number }>;
    const amt = (c: string) => lines.filter((l) => l.code === c).reduce((x, l) => x + l.amount, 0);
    t.gross += s.grossCentavos;
    t.net += Math.max(0, s.netCentavos);
    t.negativeNet = (t.negativeNet ?? 0) + Math.max(0, -s.netCentavos);
    t.carryOut = (t.carryOut ?? 0) + s.carryOverCentavos;
    t.sssEe += s.sssEeCentavos;
    t.sssEr += s.sssErCentavos + s.sssEcCentavos;
    t.philhealthEe += s.philhealthEeCentavos;
    t.philhealthEr += s.philhealthErCentavos;
    t.pagibigEe += s.pagibigEeCentavos;
    t.pagibigEr += s.pagibigErCentavos;
    t.tax += s.withholdingTaxCentavos;
    t.sssLoan += amt("SSS_LOAN");
    t.pagibigLoan += amt("PAGIBIG_LOAN");
    t.cashAdvance += amt("CASH_ADVANCE");
    t.carryIn += amt("CARRY_IN");
    t.otherDeductions += amt("WATER") + amt("ADJ") - lines.filter((l) => l.code === "ADJ" && (l as { kind?: string }).kind === "EARNING").reduce((x, l) => x + l.amount, 0);
    const pos = Math.max(0, s.netCentavos);
    if (s.employee.payProfile?.payMethod === "BANK") bankNet += pos;
    else cashNet += pos;
    advancesReleased += ((s.inputs as { attendance?: { caNew?: number } } | null)?.attendance?.caNew ?? 0);
  }
  return { t, cashNet, bankNet, advancesReleased };
}

/** Run approved: accrue salaries, contributions and payables. */
export async function postPayrollApproval(runId: string, actorId: string, tx: Tx) {
  const run = await tx.payrollRun.findUniqueOrThrow({ where: { id: runId }, include: { period: true } });
  const { t } = await payrollTotals(runId, tx);
  if (!t.gross && !t.net) return null;
  return postEntry({ date: ymdOf(run.period.endDate), memo: `Payroll ${run.period.code} (accrual)`, source: "PAYROLL", sourceId: runId, lines: payrollAccrual(t) }, actorId, tx);
}

/** Run paid: settle net pay from cash and the bank; book released cash advances. */
export async function postPayrollPayment(runId: string, payDate: Ymd, actorId: string, tx: Tx) {
  const run = await tx.payrollRun.findUniqueOrThrow({ where: { id: runId }, include: { period: true } });
  const { cashNet, bankNet, advancesReleased } = await payrollTotals(runId, tx);
  if (!cashNet && !bankNet && !advancesReleased) return null;
  return postEntry({ date: payDate, memo: `Payroll ${run.period.code} (paid)`, source: "PAYMENT", sourceId: runId, lines: payrollPayment({ cashNet, bankNet, advancesReleased }) }, actorId, tx);
}

// ── Invoices, bills, payments, expenses ─────────────────────────────────────

async function nextInvoiceNumber(tx: Tx) {
  const y = toManilaYmd().slice(0, 4);
  const last = await tx.invoice.findFirst({ where: { number: { startsWith: `INV-${y}-` } }, orderBy: { number: "desc" } });
  return `INV-${y}-${String(last ? Number(last.number.slice(9)) + 1 : 1).padStart(4, "0")}`;
}

export async function createInvoice(input: { customerId: string; date: Ymd; dueDate: Ymd; subtotal: number; vat: number; memo?: string; jobOrderId?: string | null }, actorId: string) {
  return db.$transaction(async (tx) => {
    const inv = await tx.invoice.create({
      data: {
        number: await nextInvoiceNumber(tx),
        customerId: input.customerId,
        date: date(input.date),
        dueDate: date(input.dueDate),
        subtotalCentavos: input.subtotal,
        vatCentavos: input.vat,
        totalCentavos: input.subtotal + input.vat,
        memo: input.memo ?? null,
        jobOrderId: input.jobOrderId ?? null,
      },
    });
    await postEntry({ date: input.date, memo: `Invoice ${inv.number}`, source: "SALES", sourceId: inv.id, lines: invoiceIssued({ subtotal: input.subtotal, vat: input.vat }) }, actorId, tx);
    await audit({ actorId, action: "CREATE", entity: "Invoice", entityId: inv.id, after: inv }, tx);
    return inv;
  }, TX);
}

export async function createBill(input: { vendorId: string; number: string; date: Ymd; dueDate: Ymd; subtotal: number; vat: number; expenseAccountId: string; memo?: string }, actorId: string) {
  return db.$transaction(async (tx) => {
    const bill = await tx.bill.create({
      data: {
        number: input.number,
        vendorId: input.vendorId,
        date: date(input.date),
        dueDate: date(input.dueDate),
        subtotalCentavos: input.subtotal,
        vatCentavos: input.vat,
        totalCentavos: input.subtotal + input.vat,
        memo: input.memo ?? null,
      },
    });
    await postEntry({ date: input.date, memo: `Bill ${input.number}`, source: "PURCHASE", sourceId: bill.id, lines: billEntered({ subtotal: input.subtotal, vat: input.vat, expense: `id:${input.expenseAccountId}` }) }, actorId, tx);
    await audit({ actorId, action: "CREATE", entity: "Bill", entityId: bill.id, after: bill }, tx);
    return bill;
  }, TX);
}

/** Record a payment against an invoice (IN) or a bill (OUT); updates paid and status. */
export async function recordPayment(input: { kind: "INVOICE" | "BILL"; docId: string; date: Ymd; amount: number; cashAccountId: string; method?: string; reference?: string }, actorId: string) {
  return db.$transaction(async (tx) => {
    const doc = input.kind === "INVOICE" ? await tx.invoice.findUniqueOrThrow({ where: { id: input.docId } }) : await tx.bill.findUniqueOrThrow({ where: { id: input.docId } });
    const open = doc.totalCentavos - doc.paidCentavos;
    if (input.amount <= 0 || input.amount > open) throw new AccountingError(`Enter an amount up to the open balance (${(open / 100).toFixed(2)}).`);
    const cash = await tx.ledgerAccount.findUniqueOrThrow({ where: { id: input.cashAccountId } });
    if (!cash.isCash) throw new AccountingError("Pick a cash or bank account.");
    const payment = await tx.payment.create({
      data: {
        direction: input.kind === "INVOICE" ? "IN" : "OUT",
        date: date(input.date),
        amountCentavos: input.amount,
        accountId: cash.id,
        method: input.method ?? null,
        reference: input.reference ?? null,
        invoiceId: input.kind === "INVOICE" ? doc.id : null,
        billId: input.kind === "BILL" ? doc.id : null,
      },
    });
    const paid = doc.paidCentavos + input.amount;
    const status = paid >= doc.totalCentavos ? "PAID" : "PARTIALLY_PAID";
    if (input.kind === "INVOICE") await tx.invoice.update({ where: { id: doc.id }, data: { paidCentavos: paid, status } });
    else await tx.bill.update({ where: { id: doc.id }, data: { paidCentavos: paid, status } });
    await postEntry(
      {
        date: input.date,
        memo: `${input.kind === "INVOICE" ? "Payment received" : "Bill paid"}: ${doc.number}`,
        source: "PAYMENT",
        sourceId: payment.id,
        lines: input.kind === "INVOICE" ? paymentReceived(input.amount, `id:${cash.id}`) : billPaid(input.amount, `id:${cash.id}`),
      },
      actorId,
      tx,
    );
    await audit({ actorId, action: "CREATE", entity: "Payment", entityId: payment.id, after: payment }, tx);
    return payment;
  }, TX);
}

export async function decideExpense(claimId: string, decision: "APPROVED" | "REJECTED", expenseAccountId: string | null, note: string | null, actorId: string) {
  return db.$transaction(async (tx) => {
    const claim = await tx.expenseClaim.findUniqueOrThrow({ where: { id: claimId } });
    if (claim.status !== "PENDING") throw new AccountingError("That claim was already decided.");
    const after = await tx.expenseClaim.update({ where: { id: claimId }, data: { status: decision, decidedById: actorId, decidedAt: new Date(), decisionNote: note } });
    if (decision === "APPROVED") {
      if (!expenseAccountId) throw new AccountingError("Pick the expense account.");
      await postEntry({ date: ymdOf(claim.date), memo: `Expense claim: ${claim.description}`, source: "EXPENSE", sourceId: claim.id, lines: expenseApproved(claim.amountCentavos, `id:${expenseAccountId}`) }, actorId, tx);
    }
    await audit({ actorId, action: decision === "APPROVED" ? "APPROVE" : "REJECT", entity: "ExpenseClaim", entityId: claim.id, before: claim, after }, tx);
    return after;
  }, TX);
}

export async function reimburseExpense(claimId: string, cashAccountId: string, day: Ymd, actorId: string) {
  return db.$transaction(async (tx) => {
    const claim = await tx.expenseClaim.findUniqueOrThrow({ where: { id: claimId } });
    if (claim.status !== "APPROVED") throw new AccountingError("Only approved claims can be reimbursed.");
    const after = await tx.expenseClaim.update({ where: { id: claimId }, data: { status: "REIMBURSED" } });
    await postEntry({ date: day, memo: `Reimbursed: ${claim.description}`, source: "PAYMENT", sourceId: claim.id, lines: expenseReimbursed(claim.amountCentavos, `id:${cashAccountId}`) }, actorId, tx);
    await audit({ actorId, action: "UPDATE", entity: "ExpenseClaim", entityId: claim.id, before: claim, after }, tx);
    return after;
  }, TX);
}

// ── Period close ────────────────────────────────────────────────────────────

export async function lockMonth(month: string, actorId: string) {
  const row = await db.accountingPeriodLock.create({ data: { month, lockedById: actorId } });
  await audit({ actorId, action: "CREATE", entity: "AccountingPeriodLock", entityId: month, after: row });
}

export async function unlockMonth(month: string, reason: string, actorId: string) {
  const row = await db.accountingPeriodLock.delete({ where: { month } });
  await audit({ actorId, action: "DELETE", entity: "AccountingPeriodLock", entityId: month, before: row, after: { reason } });
}

// ── Remittances ─────────────────────────────────────────────────────────────

export const REMITTANCE_AGENCIES = [
  { key: "SSS", label: "SSS contributions" },
  { key: "PHILHEALTH", label: "PhilHealth premiums" },
  { key: "PAGIBIG", label: "Pag-IBIG contributions" },
  { key: "BIR_1601C", label: "BIR 1601-C withholding" },
] as const;

/** Due-day rules per agency ([CONFIRM] with the accountant; editable setting). */
export async function remittanceRules(): Promise<Record<string, number | "EOM">> {
  const row = await db.setting.findUnique({ where: { key: "accounting.remittanceDue" } });
  return { SSS: "EOM", PHILHEALTH: 15, PAGIBIG: 15, BIR_1601C: 10, ...((row?.value as Record<string, number | "EOM"> | undefined) ?? {}) };
}

/** Build (or refresh) a month's remittance rows from payroll, and their DEADLINE calendar events. */
export async function syncRemittances(month: string, actorId: string | null) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const slips = await db.payslip.findMany({ where: { run: { isCurrent: true, status: { in: ["APPROVED", "PAID", "LOCKED"] }, period: { year: y, month: m } } } });
  const sum = (f: (s: (typeof slips)[number]) => number) => slips.reduce((x, s) => x + f(s), 0);
  const amounts: Record<string, number> = {
    SSS: sum((s) => s.sssEeCentavos + s.sssErCentavos + s.sssEcCentavos),
    PHILHEALTH: sum((s) => s.philhealthEeCentavos + s.philhealthErCentavos),
    PAGIBIG: sum((s) => s.pagibigEeCentavos + s.pagibigErCentavos),
    BIR_1601C: sum((s) => s.withholdingTaxCentavos),
  };
  const rules = await remittanceRules();
  for (const a of REMITTANCE_AGENCIES) {
    const due = remittanceDue(month, rules[a.key] ?? 10);
    const existing = await db.remittance.findUnique({ where: { agency_month: { agency: a.key, month } } });
    if (existing?.paidOn) continue; // paid rows keep their amount
    const row = await db.remittance.upsert({
      where: { agency_month: { agency: a.key, month } },
      create: { agency: a.key, month, dueDate: date(due), amountCentavos: amounts[a.key] ?? 0 },
      update: { dueDate: date(due), amountCentavos: amounts[a.key] ?? 0 },
    });
    const ev = await db.calendarEvent.findFirst({ where: { sourceType: "Remittance", sourceId: row.id } });
    const data = {
      title: `${a.label} due (${month})`,
      start: date(due),
      end: date(due),
      allDay: true,
      type: "DEADLINE" as const,
      visibility: "ROLES" as const,
      roleKeys: ["ADMIN"],
      sourceType: "Remittance",
      sourceId: row.id,
    };
    if (ev) await db.calendarEvent.update({ where: { id: ev.id }, data });
    else await db.calendarEvent.create({ data: { ...data, createdById: actorId } });
  }
}

export async function markRemittancePaid(id: string, input: { paidOn: Ymd; reference: string; proofUploadId?: string | null }, actorId: string) {
  const before = await db.remittance.findUniqueOrThrow({ where: { id } });
  const after = await db.remittance.update({ where: { id }, data: { paidOn: date(input.paidOn), reference: input.reference, proofUploadId: input.proofUploadId ?? before.proofUploadId } });
  await audit({ actorId, action: "UPDATE", entity: "Remittance", entityId: id, before, after });
  await db.calendarEvent.updateMany({ where: { sourceType: "Remittance", sourceId: id }, data: { title: `${before.agency} remitted (${before.month})`, tentative: false } });
  return after;
}

// ── Ledger reads ────────────────────────────────────────────────────────────

export async function postedLines(where: { from?: Ymd; to?: Ymd } = {}): Promise<PostedLine[]> {
  const rows = await db.journalLine.findMany({
    where: { entry: { status: { not: "DRAFT" }, date: { ...(where.from ? { gte: date(where.from) } : {}), ...(where.to ? { lte: date(where.to) } : {}) } } },
    include: { entry: { select: { date: true, number: true, memo: true } } },
  });
  return rows.map((l) => ({ accountId: l.accountId, date: ymdOf(l.entry.date), debit: l.debitCentavos, credit: l.creditCentavos, entryNumber: l.entry.number, memo: l.entry.memo }));
}

export async function accounts() {
  return db.ledgerAccount.findMany({ orderBy: { code: "asc" } });
}
