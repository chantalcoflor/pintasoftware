import { describe, expect, it } from "vitest";

import {
  UnbalancedError,
  billEntered,
  billPaid,
  expenseApproved,
  expenseReimbursed,
  invoiceIssued,
  normalize,
  paymentReceived,
  payrollAccrual,
  payrollPayment,
  splitVatInclusive,
  totals,
  websiteOrderPaid,
  type DraftLine,
} from "./journal";
import { aging, balanceSheet, generalLedger, incomeStatement, journalCsv, remittanceDue, trialBalance, type AccountRef, type PostedLine } from "./reports";

const c = (p: number) => Math.round(p * 100);
const sum = (lines: DraftLine[], key: string, side: "debit" | "credit") => lines.filter((l) => l.account === key).reduce((s, l) => s + l[side], 0);

const PAYROLL = {
  gross: c(20_000),
  sssEe: c(1_000),
  sssEr: c(2_030),
  philhealthEe: c(250),
  philhealthEr: c(250),
  pagibigEe: c(200),
  pagibigEr: c(200),
  tax: c(0),
  sssLoan: c(500),
  pagibigLoan: c(250),
  cashAdvance: c(2_000),
  otherDeductions: c(80),
  carryIn: 0,
  net: 0,
};
PAYROLL.net = PAYROLL.gross - PAYROLL.sssEe - PAYROLL.philhealthEe - PAYROLL.pagibigEe - PAYROLL.tax - PAYROLL.sssLoan - PAYROLL.pagibigLoan - PAYROLL.cashAdvance - PAYROLL.otherDeductions;

describe("every auto-posting balances", () => {
  it("payroll accrual", () => {
    const l = payrollAccrual(PAYROLL);
    const t = totals(l);
    expect(t.debit).toBe(t.credit);
    expect(t.debit).toBe(PAYROLL.gross + PAYROLL.sssEr + PAYROLL.philhealthEr + PAYROLL.pagibigEr);
    expect(sum(l, "SALARIES_PAYABLE", "credit")).toBe(PAYROLL.net);
    expect(sum(l, "SSS_PAYABLE", "credit")).toBe(c(1_000 + 2_030));
    expect(l.some((x) => x.account === "WTAX_PAYABLE")).toBe(false); // zero lines dropped
  });
  it("negative net (legacy) becomes an employee advance", () => {
    const l = payrollAccrual({ ...PAYROLL, gross: 0, sssEe: 0, sssEr: 0, philhealthEe: 0, philhealthEr: 0, pagibigEr: c(200), sssLoan: 0, pagibigLoan: 0, cashAdvance: 0, otherDeductions: 0, net: -c(200) });
    expect(sum(l, "EMPLOYEE_ADVANCES", "debit")).toBe(c(200));
    expect(totals(l).debit).toBe(totals(l).credit);
  });
  it("one negative payslip inside a positive run still balances and clears the payable", () => {
    const l = payrollAccrual({ ...PAYROLL, net: PAYROLL.net + c(200), pagibigEe: PAYROLL.pagibigEe, negativeNet: c(200) });
    expect(totals(l).debit).toBe(totals(l).credit);
    expect(sum(l, "SALARIES_PAYABLE", "credit")).toBe(PAYROLL.net + c(200));
  });
  it("deductions carried to the next cut-off are an employee advance", () => {
    // Pay 1,000; deductions 1,300 → net held at 0, 300 carried
    const l = payrollAccrual({ ...PAYROLL, gross: c(1_000), sssEe: 0, sssEr: 0, philhealthEe: 0, philhealthEr: 0, pagibigEe: c(200), pagibigEr: c(200), tax: 0, sssLoan: c(1_100), pagibigLoan: 0, cashAdvance: 0, otherDeductions: 0, net: 0, carryOut: c(300) });
    expect(totals(l).debit).toBe(totals(l).credit);
    expect(sum(l, "EMPLOYEE_ADVANCES", "debit")).toBe(c(300));
  });
  it("payroll payment by cash and bank, plus released advances", () => {
    const l = payrollPayment({ cashNet: c(10_000), bankNet: c(5_000), advancesReleased: c(1_000) });
    expect(totals(l).debit).toBe(totals(l).credit);
    expect(sum(l, "CASH_ON_HAND", "credit")).toBe(c(11_000));
  });
  it.each([
    ["website order via PayMongo", websiteOrderPaid({ total: c(11_200), vat: c(1_200), shipping: 0, via: "PAYMONGO" })],
    ["website order with delivery", websiteOrderPaid({ total: c(5_850), vat: c(600), shipping: c(250), via: "BANK" })],
    ["invoice", invoiceIssued({ subtotal: c(50_000), vat: c(6_000) })],
    ["payment received", paymentReceived(c(56_000))],
    ["bill", billEntered({ subtotal: c(10_000), vat: c(1_200), expense: "INVENTORY_RAW" })],
    ["bill paid", billPaid(c(11_200))],
    ["expense approved", expenseApproved(c(450), "MISC_EXPENSE")],
    ["expense reimbursed", expenseReimbursed(c(450))],
  ])("%s", (_n, lines) => {
    const t = totals(lines);
    expect(t.debit).toBe(t.credit);
    expect(t.debit).toBeGreaterThan(0);
  });
});

describe("VAT", () => {
  it("website order keeps the website's VAT exactly", () => {
    const l = websiteOrderPaid({ total: c(1_000), vat: c(107.14), shipping: 0, via: "PAYMONGO" });
    expect(sum(l, "OUTPUT_VAT", "credit")).toBe(c(107.14));
    expect(sum(l, "SALES_PRODUCTS", "credit")).toBe(c(892.86));
  });
  it("splits a VAT-inclusive amount at 12%", () => {
    expect(splitVatInclusive(c(1_120))).toEqual({ net: c(1_000), vat: c(120) });
    expect(splitVatInclusive(c(1_000))).toEqual({ net: c(892.86), vat: c(107.14) });
  });
});

describe("validation", () => {
  it("rejects unbalanced, one-line and fractional entries", () => {
    expect(() => normalize([{ account: "CASH_ON_HAND", debit: 100, credit: 0 }, { account: "OTHER_INCOME", debit: 0, credit: 99 }])).toThrow(UnbalancedError);
    expect(() => normalize([{ account: "CASH_ON_HAND", debit: 100, credit: 100 }])).toThrow(UnbalancedError);
    expect(() => normalize([{ account: "CASH_ON_HAND", debit: 1.5, credit: 0 }, { account: "OTHER_INCOME", debit: 0, credit: 1.5 }])).toThrow(UnbalancedError);
  });
});

const A: AccountRef[] = [
  { id: "cash", code: "1000", name: "Cash", type: "ASSET" },
  { id: "ar", code: "1100", name: "AR", type: "ASSET" },
  { id: "ap", code: "2000", name: "AP", type: "LIABILITY" },
  { id: "cap", code: "3000", name: "Capital", type: "EQUITY" },
  { id: "sales", code: "4000", name: "Sales", type: "REVENUE" },
  { id: "rent", code: "6000", name: "Rent", type: "EXPENSE" },
];
const L: PostedLine[] = [
  { accountId: "cash", date: "2026-01-01", debit: 100_000, credit: 0 },
  { accountId: "cap", date: "2026-01-01", debit: 0, credit: 100_000 },
  { accountId: "ar", date: "2026-02-10", debit: 50_000, credit: 0 },
  { accountId: "sales", date: "2026-02-10", debit: 0, credit: 50_000 },
  { accountId: "rent", date: "2026-02-15", debit: 20_000, credit: 0 },
  { accountId: "ap", date: "2026-02-15", debit: 0, credit: 20_000 },
  { accountId: "cash", date: "2026-03-01", debit: 30_000, credit: 0 },
  { accountId: "ar", date: "2026-03-01", debit: 0, credit: 30_000 },
];

describe("statements", () => {
  it("trial balance balances", () => {
    const tb = trialBalance(A, L);
    expect(tb.balanced).toBe(true);
    expect(tb.total.debit).toBe(100_000 + 30_000 + 20_000 + 20_000);
  });
  it("income statement for February", () => {
    const is = incomeStatement(A, L, "2026-02-01", "2026-02-28");
    expect(is.netIncome).toBe(30_000);
  });
  it("balance sheet balances with current earnings", () => {
    const bs = balanceSheet(A, L, "2026-03-31");
    expect(bs.totalAssets).toBe(150_000);
    expect(bs.currentEarnings).toBe(30_000);
    expect(bs.balanced).toBe(true);
  });
  it("general ledger running balance with opening", () => {
    const gl = generalLedger(A[0]!, L, "2026-02-01", "2026-12-31");
    expect(gl.opening).toBe(100_000);
    expect(gl.closing).toBe(130_000);
  });
  it("aging buckets", () => {
    expect(aging([{ dueDate: "2026-03-01", open: 100 }, { dueDate: "2026-01-15", open: 50 }, { dueDate: "2025-10-01", open: 25 }, { dueDate: "2026-04-10", open: 10 }], "2026-03-20")).toEqual({
      current: 10,
      d1_30: 100,
      d31_60: 0,
      d61_90: 50, // 64 days late
      d90: 25,
    });
  });
  it("remittance due dates", () => {
    expect(remittanceDue("2026-06", 10)).toBe("2026-07-10");
    expect(remittanceDue("2026-12", 15)).toBe("2027-01-15");
    expect(remittanceDue("2026-01", "EOM")).toBe("2026-02-28");
  });
  it("journal CSV neutralises formulas", () => {
    const csv = journalCsv([{ number: "JE-1", date: "2026-01-01", memo: "=HYPERLINK()", code: "1000", account: "Cash", debit: 100, credit: 0 }]);
    expect(csv.split("\n")[1]).toBe("JE-1,2026-01-01,'=HYPERLINK(),1000,Cash,1.00,");
  });
});
