/**
 * Payroll decisions CPPMI still has to make (docs/pinta/payroll-open-questions.md).
 * Shown as a checklist on the ADMIN dashboard until each is ticked off.
 * Resolved ids live in Setting "payroll.openQuestions.resolved".
 */
export const PAYROLL_OPEN_QUESTIONS = [
  { id: "philhealth-rate", text: "PhilHealth: switch from 4.5% ÷ 2 (workbook) to 2.5% of A + B basic with floor and ceiling" },
  { id: "pagibig-flat", text: "Pag-IBIG: keep the flat ₱200 in cut-off A or compute from the table" },
  { id: "tax-method", text: "Withholding tax: per cut-off or monthly in B; who is a minimum-wage earner" },
  { id: "ot-rule", text: "Overtime: flat 125% or DOLE multipliers for rest days and holidays" },
  { id: "holiday-work", text: "Work on a regular holiday: 100% (workbook) or 200% (DOLE)" },
  { id: "rate-changes", text: "Confirm the June mid-month rate changes and their effective dates" },
  { id: "on-hold", text: "Pay rate and status for the employees on hold (missing rate or employee number)" },
  { id: "negative-net", text: "Negative net pay: carry to the next cut-off instead of paying below zero" },
  { id: "loan-balances", text: "Confirm cash-advance, SSS-loan and Pag-IBIG-loan balances" },
  { id: "thirteenth-window", text: "13th month window: December–November or the calendar year" },
  { id: "printer-paper", text: "Payslip printer paper size (A4, Letter or Legal)" },
  { id: "bank-format", text: "Payroll bank and its upload file format" },
] as const;

export type OpenQuestionId = (typeof PAYROLL_OPEN_QUESTIONS)[number]["id"];
export const OPEN_QUESTIONS_KEY = "payroll.openQuestions.resolved";
