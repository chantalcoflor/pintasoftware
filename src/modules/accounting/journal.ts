/**
 * Light double-entry: pure posting rules. Accounts are referenced by their systemKey
 * (LedgerAccount.systemKey) so the chart stays editable. Every builder returns balanced
 * lines; amounts are integer centavos.
 */

export type SystemKey =
  | "CASH_ON_HAND"
  | "CASH_IN_BANK"
  | "PAYMONGO_CLEARING"
  | "ACCOUNTS_RECEIVABLE"
  | "EMPLOYEE_ADVANCES"
  | "INVENTORY_RAW"
  | "INPUT_VAT"
  | "ACCOUNTS_PAYABLE"
  | "OUTPUT_VAT"
  | "SSS_PAYABLE"
  | "PHILHEALTH_PAYABLE"
  | "PAGIBIG_PAYABLE"
  | "WTAX_PAYABLE"
  | "SSS_LOAN_PAYABLE"
  | "PAGIBIG_LOAN_PAYABLE"
  | "SALARIES_PAYABLE"
  | "SALES_PRODUCTS"
  | "SALES_SERVICES"
  | "DELIVERY_INCOME"
  | "OTHER_INCOME"
  | "SALARIES_EXPENSE"
  | "EMPLOYER_CONTRIBUTIONS"
  | "THIRTEENTH_MONTH"
  | "MISC_EXPENSE";

export interface DraftLine {
  /** A systemKey, or "id:<accountId>" for a specific account */
  account: SystemKey | `id:${string}`;
  debit: number;
  credit: number;
  description?: string;
}

export class UnbalancedError extends Error {}

const dr = (account: DraftLine["account"], amount: number, description?: string): DraftLine => ({ account, debit: amount, credit: 0, description });
const cr = (account: DraftLine["account"], amount: number, description?: string): DraftLine => ({ account, debit: 0, credit: amount, description });

/** Drops zero lines, flips negatives to the other side, merges duplicates, and checks the balance. */
export function normalize(lines: DraftLine[]): DraftLine[] {
  const by = new Map<string, DraftLine>();
  for (const l of lines) {
    if (!Number.isInteger(l.debit) || !Number.isInteger(l.credit)) throw new UnbalancedError("Amounts must be whole centavos.");
    const net = l.debit - l.credit;
    if (net === 0) continue;
    const key = `${l.account}|${l.description ?? ""}|${net > 0 ? "D" : "C"}`;
    const cur = by.get(key);
    if (cur) {
      cur.debit += Math.max(net, 0);
      cur.credit += Math.max(-net, 0);
    } else by.set(key, { account: l.account, debit: Math.max(net, 0), credit: Math.max(-net, 0), description: l.description });
  }
  const out = [...by.values()];
  assertBalanced(out);
  return out;
}

export function totals(lines: DraftLine[]) {
  return lines.reduce((t, l) => ({ debit: t.debit + l.debit, credit: t.credit + l.credit }), { debit: 0, credit: 0 });
}

export function assertBalanced(lines: DraftLine[]) {
  const t = totals(lines);
  if (lines.length < 2) throw new UnbalancedError("An entry needs at least two lines.");
  if (t.debit !== t.credit) throw new UnbalancedError(`Debits ${t.debit} and credits ${t.credit} don't balance.`);
  if (t.debit === 0) throw new UnbalancedError("The entry has no amounts.");
}

// ── Payroll ─────────────────────────────────────────────────────────────────

export interface PayrollTotals {
  gross: number;
  /** Net pay owed (sum of positive nets) */
  net: number;
  sssEe: number;
  sssEr: number; // incl. EC
  philhealthEe: number;
  philhealthEr: number;
  pagibigEe: number;
  pagibigEr: number;
  tax: number;
  sssLoan: number;
  pagibigLoan: number;
  cashAdvance: number;
  /** Water, deduction adjustments and other company deductions */
  otherDeductions: number;
  /** Balance carried in from an earlier negative net (recovers an advance) */
  carryIn: number;
  /** Sum of negative nets (legacy mode allows them), as a positive number */
  negativeNet?: number;
  /** Deductions that didn't fit this pay and carry to the next cut-off (compliant mode) */
  carryOut?: number;
}

/** On approval: expense the payroll and set up what is owed to employees and agencies. */
export function payrollAccrual(t: PayrollTotals): DraftLine[] {
  const er = t.sssEr + t.philhealthEr + t.pagibigEr;
  const lines: DraftLine[] = [
    dr("SALARIES_EXPENSE", t.gross, "Gross pay"),
    dr("EMPLOYER_CONTRIBUTIONS", er, "Employer SSS, PhilHealth, Pag-IBIG"),
    cr("SSS_PAYABLE", t.sssEe + t.sssEr, "SSS EE + ER + EC"),
    cr("PHILHEALTH_PAYABLE", t.philhealthEe + t.philhealthEr, "PhilHealth EE + ER"),
    cr("PAGIBIG_PAYABLE", t.pagibigEe + t.pagibigEr, "Pag-IBIG EE + ER"),
    cr("WTAX_PAYABLE", t.tax, "Withholding tax"),
    cr("SSS_LOAN_PAYABLE", t.sssLoan, "SSS loan instalments"),
    cr("PAGIBIG_LOAN_PAYABLE", t.pagibigLoan, "Pag-IBIG loan instalments"),
    cr("EMPLOYEE_ADVANCES", t.cashAdvance + t.carryIn, "Cash advances repaid"),
    cr("OTHER_INCOME", t.otherDeductions, "Water and other deductions"),
    // A negative net (legacy) is money the employee owes: an advance, not a payable
    t.net >= 0 ? cr("SALARIES_PAYABLE", t.net, "Net pay") : dr("EMPLOYEE_ADVANCES", -t.net, "Negative net pay"),
    dr("EMPLOYEE_ADVANCES", t.negativeNet ?? 0, "Negative net pay"),
    dr("EMPLOYEE_ADVANCES", t.carryOut ?? 0, "Deductions carried to next cut-off"),
  ];
  return normalize(lines);
}

/** On "mark paid": settle net pay from cash (cash-paid) or the bank, and book released advances. */
export function payrollPayment(p: { cashNet: number; bankNet: number; advancesReleased: number }): DraftLine[] {
  return normalize([
    dr("SALARIES_PAYABLE", p.cashNet + p.bankNet, "Net pay released"),
    cr("CASH_ON_HAND", p.cashNet, "Cash payroll"),
    cr("CASH_IN_BANK", p.bankNet, "Bank payroll"),
    dr("EMPLOYEE_ADVANCES", p.advancesReleased, "Cash advances released"),
    cr("CASH_ON_HAND", p.advancesReleased, "Cash advances released"),
  ]);
}

// ── Sales and purchases ─────────────────────────────────────────────────────

/** Website order paid (Stage 9): VAT exactly as the website computed it, never recomputed. */
export function websiteOrderPaid(o: { total: number; vat: number; shipping: number; via: "PAYMONGO" | "BANK" | "CASH" }): DraftLine[] {
  const cash = o.via === "PAYMONGO" ? "PAYMONGO_CLEARING" : o.via === "BANK" ? "CASH_IN_BANK" : "CASH_ON_HAND";
  return normalize([
    dr(cash, o.total, "Order paid"),
    cr("OUTPUT_VAT", o.vat, "Output VAT (from the website)"),
    cr("DELIVERY_INCOME", o.shipping, "Delivery"),
    cr("SALES_PRODUCTS", o.total - o.vat - o.shipping, "Product sales"),
  ]);
}

export function invoiceIssued(i: { subtotal: number; vat: number; revenue?: SystemKey }): DraftLine[] {
  return normalize([
    dr("ACCOUNTS_RECEIVABLE", i.subtotal + i.vat, "Invoice"),
    cr(i.revenue ?? "SALES_SERVICES", i.subtotal, "Sales"),
    cr("OUTPUT_VAT", i.vat, "Output VAT"),
  ]);
}

export function paymentReceived(amount: number, into: DraftLine["account"] = "CASH_IN_BANK"): DraftLine[] {
  return normalize([dr(into, amount, "Payment received"), cr("ACCOUNTS_RECEIVABLE", amount, "Payment received")]);
}

export function billEntered(b: { subtotal: number; vat: number; expense: DraftLine["account"] }): DraftLine[] {
  return normalize([dr(b.expense, b.subtotal, "Bill"), dr("INPUT_VAT", b.vat, "Input VAT"), cr("ACCOUNTS_PAYABLE", b.subtotal + b.vat, "Bill")]);
}

export function billPaid(amount: number, from: DraftLine["account"] = "CASH_IN_BANK"): DraftLine[] {
  return normalize([dr("ACCOUNTS_PAYABLE", amount, "Bill paid"), cr(from, amount, "Bill paid")]);
}

/** Expense claim approved: owed to the employee until reimbursed. */
export function expenseApproved(amount: number, expense: DraftLine["account"]): DraftLine[] {
  return normalize([dr(expense, amount, "Expense claim"), cr("ACCOUNTS_PAYABLE", amount, "Owed to employee")]);
}

export function expenseReimbursed(amount: number, from: DraftLine["account"] = "CASH_ON_HAND"): DraftLine[] {
  return normalize([dr("ACCOUNTS_PAYABLE", amount, "Expense reimbursed"), cr(from, amount, "Expense reimbursed")]);
}

/** VAT-inclusive amount → { net, vat } at a rate in bps (12% = 1200), rounded half-up. */
export function splitVatInclusive(totalCentavos: number, rateBps = 1200) {
  const net = Math.round((totalCentavos * 10_000) / (10_000 + rateBps));
  return { net, vat: totalCentavos - net };
}
