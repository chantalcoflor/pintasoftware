"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { isYmd, toManilaYmd } from "@/lib/dates";
import { pesosToCentavos } from "@/lib/money";
import { saveUpload, UploadError } from "@/lib/uploads";

import { UnbalancedError } from "./journal";
import {
  AccountingError,
  createBill,
  createInvoice,
  decideExpense,
  lockMonth,
  markRemittancePaid,
  postEntry,
  recordPayment,
  reimburseExpense,
  syncRemittances,
  unlockMonth,
} from "./service";

export interface ActionResult {
  ok: boolean;
  message?: string;
  error?: string;
}

const id = z.string().min(1).max(40);
const ymd = z.string().refine(isYmd, "Pick a date.");
const pesos = z.coerce.number().min(0, "Amounts can't be negative.").max(100_000_000);
const month = z.string().regex(/^\d{4}-\d{2}$/, "Pick a month.");

async function wrap(fn: () => Promise<ActionResult>, fallback: string): Promise<ActionResult> {
  try {
    const r = await fn();
    revalidatePath("/admin/accounting", "layout");
    return r;
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? fallback };
    if (e instanceof AccountingError || e instanceof UnbalancedError || e instanceof AuthError || e instanceof UploadError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: fallback };
  }
}

const manualSchema = z.object({
  date: ymd,
  memo: z.string().trim().min(3, "Describe the entry.").max(300),
  lines: z
    .array(z.object({ accountId: id, debit: pesos, credit: pesos, description: z.string().trim().max(200).optional() }))
    .min(2, "Add at least two lines."),
});

export async function postManualEntryAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    const v = manualSchema.parse(input);
    const e = await postEntry(
      {
        date: v.date,
        memo: v.memo,
        source: "MANUAL",
        lines: v.lines.map((l) => ({ account: `id:${l.accountId}` as const, debit: pesosToCentavos(l.debit), credit: pesosToCentavos(l.credit), description: l.description || undefined })),
      },
      user.id,
    );
    return { ok: true, message: `Posted ${e.number}.` };
  }, "Couldn't post the entry.");
}

const accountSchema = z.object({
  code: z.string().trim().regex(/^\d{3,6}$/, "Codes are 3 to 6 digits."),
  name: z.string().trim().min(2).max(120),
  type: z.enum(["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"]),
  isCash: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
});

export async function saveAccountAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    const accountId = fd.get("id") ? id.parse(fd.get("id")) : null;
    const v = accountSchema.parse(Object.fromEntries(fd));
    const clash = await db.ledgerAccount.findFirst({ where: { code: v.code, ...(accountId ? { NOT: { id: accountId } } : {}) } });
    if (clash) throw new AccountingError(`Code ${v.code} is used by ${clash.name}.`);
    if (accountId) {
      const before = await db.ledgerAccount.findUniqueOrThrow({ where: { id: accountId } });
      if (before.systemKey && before.type !== v.type) throw new AccountingError("Auto-posting accounts can't change type.");
      const after = await db.ledgerAccount.update({ where: { id: accountId }, data: v });
      await audit({ actorId: user.id, action: "UPDATE", entity: "LedgerAccount", entityId: accountId, before, after });
      return { ok: true, message: "Account saved." };
    }
    const row = await db.ledgerAccount.create({ data: v });
    await audit({ actorId: user.id, action: "CREATE", entity: "LedgerAccount", entityId: row.id, after: row });
    return { ok: true, message: "Account added." };
  }, "Couldn't save the account.");
}

export async function toggleAccountAction(accountId: string): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    const before = await db.ledgerAccount.findUniqueOrThrow({ where: { id: id.parse(accountId) } });
    if (before.systemKey && before.isActive) throw new AccountingError("Auto-posting accounts stay active.");
    const after = await db.ledgerAccount.update({ where: { id: before.id }, data: { isActive: !before.isActive } });
    await audit({ actorId: user.id, action: "UPDATE", entity: "LedgerAccount", entityId: before.id, before, after });
    return { ok: true, message: after.isActive ? "Account reactivated." : "Account deactivated." };
  }, "Couldn't change the account.");
}

const invoiceSchema = z.object({
  customerId: id,
  date: ymd,
  dueDate: ymd,
  subtotal: pesos.refine((n) => n > 0, "Enter the amount."),
  vat: pesos,
  memo: z.string().trim().max(300).optional(),
});

export async function createInvoiceAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    const v = invoiceSchema.parse(Object.fromEntries(fd));
    if (v.dueDate < v.date) throw new AccountingError("The due date is before the invoice date.");
    const inv = await createInvoice({ ...v, subtotal: pesosToCentavos(v.subtotal), vat: pesosToCentavos(v.vat) }, user.id);
    return { ok: true, message: `Invoice ${inv.number} created.` };
  }, "Couldn't create the invoice.");
}

const billSchema = z.object({
  vendorId: z.string().max(40).optional(),
  vendorName: z.string().trim().max(120).optional(),
  number: z.string().trim().min(1, "Enter the supplier's bill number.").max(60),
  date: ymd,
  dueDate: ymd,
  subtotal: pesos.refine((n) => n > 0, "Enter the amount."),
  vat: pesos,
  expenseAccountId: id,
  memo: z.string().trim().max(300).optional(),
});

export async function createBillAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    const v = billSchema.parse(Object.fromEntries(fd));
    let vendorId = v.vendorId || "";
    if (!vendorId) {
      if (!v.vendorName) throw new AccountingError("Pick or name the supplier.");
      const vendor = (await db.vendor.findFirst({ where: { name: v.vendorName } })) ?? (await db.vendor.create({ data: { name: v.vendorName } }));
      vendorId = vendor.id;
    }
    const dupe = await db.bill.findFirst({ where: { vendorId, number: v.number } });
    if (dupe) throw new AccountingError("That supplier's bill number is already recorded.");
    await createBill({ vendorId, number: v.number, date: v.date, dueDate: v.dueDate, subtotal: pesosToCentavos(v.subtotal), vat: pesosToCentavos(v.vat), expenseAccountId: v.expenseAccountId, memo: v.memo }, user.id);
    return { ok: true, message: "Bill recorded." };
  }, "Couldn't record the bill.");
}

const paymentSchema = z.object({
  kind: z.enum(["INVOICE", "BILL"]),
  docId: id,
  date: ymd,
  amount: pesos.refine((n) => n > 0, "Enter the amount."),
  cashAccountId: id,
  method: z.string().trim().max(40).optional(),
  reference: z.string().trim().max(80).optional(),
});

export async function recordPaymentAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    const v = paymentSchema.parse(Object.fromEntries(fd));
    await recordPayment({ ...v, amount: pesosToCentavos(v.amount) }, user.id);
    return { ok: true, message: "Payment recorded." };
  }, "Couldn't record the payment.");
}

const claimSchema = z.object({
  date: ymd,
  category: z.string().trim().min(2, "Pick a category.").max(60),
  description: z.string().trim().min(3, "Describe the expense.").max(300),
  amount: pesos.refine((n) => n > 0, "Enter the amount."),
  reimburseVia: z.enum(["CASH", "PAYROLL"]),
});

/** Employee self-service: file an expense claim with a receipt. */
export async function fileExpenseClaimAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("me.expenses");
  if (!user.employeeId) return { ok: false, error: "Your account isn't linked to an employee record." };
  return wrap(async () => {
    const v = claimSchema.parse(Object.fromEntries(fd));
    if (v.date > toManilaYmd()) throw new AccountingError("The expense date is in the future.");
    const file = fd.get("receipt");
    const receipt = file instanceof File && file.size ? await saveUpload(file, { ownerId: user.id, folder: `expenses/${user.employeeId}` }) : null;
    const claim = await db.expenseClaim.create({
      data: { employeeId: user.employeeId!, date: new Date(`${v.date}T00:00:00Z`), category: v.category, description: v.description, amountCentavos: pesosToCentavos(v.amount), reimburseVia: v.reimburseVia, receiptUploadId: receipt?.id ?? null },
    });
    await audit({ actorId: user.id, action: "CREATE", entity: "ExpenseClaim", entityId: claim.id, after: claim });
    revalidatePath("/me/expenses");
    return { ok: true, message: "Claim sent to Admin." };
  }, "Couldn't file the claim.");
}

export async function decideExpenseAction(claimId: string, decision: "APPROVED" | "REJECTED", expenseAccountId: string | null, note: string | null): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    await decideExpense(id.parse(claimId), z.enum(["APPROVED", "REJECTED"]).parse(decision), expenseAccountId, note?.trim() || null, user.id);
    return { ok: true, message: decision === "APPROVED" ? "Claim approved and posted." : "Claim rejected." };
  }, "Couldn't decide the claim.");
}

export async function reimburseExpenseAction(claimId: string, cashAccountId: string): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    await reimburseExpense(id.parse(claimId), id.parse(cashAccountId), toManilaYmd(), user.id);
    return { ok: true, message: "Marked reimbursed." };
  }, "Couldn't reimburse the claim.");
}

export async function lockMonthAction(m: string): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    const v = month.parse(m);
    if (await db.accountingPeriodLock.findUnique({ where: { month: v } })) throw new AccountingError(`${v} is already closed.`);
    await lockMonth(v, user.id);
    return { ok: true, message: `${v} closed.` };
  }, "Couldn't close the month.");
}

export async function unlockMonthAction(m: string, reason: string): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    const r = z.string().trim().min(3, "Give a reason for reopening.").max(300).parse(reason);
    await unlockMonth(month.parse(m), r, user.id);
    return { ok: true, message: `${m} reopened.` };
  }, "Couldn't reopen the month.");
}

export async function syncRemittancesAction(m: string): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    await syncRemittances(month.parse(m), user.id);
    return { ok: true, message: "Remittances updated from payroll." };
  }, "Couldn't update the remittances.");
}

export async function markRemittancePaidAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("accounting.manage");
  return wrap(async () => {
    const remId = id.parse(fd.get("id"));
    const paidOn = ymd.parse(fd.get("paidOn"));
    const reference = z.string().trim().min(2, "Enter the reference number.").max(80).parse(fd.get("reference"));
    const file = fd.get("proof");
    const proof = file instanceof File && file.size ? await saveUpload(file, { ownerId: user.id, folder: "remittances" }) : null;
    await markRemittancePaid(remId, { paidOn, reference, proofUploadId: proof?.id ?? null }, user.id);
    return { ok: true, message: "Remittance marked paid." };
  }, "Couldn't save the remittance.");
}
