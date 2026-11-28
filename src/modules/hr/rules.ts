/**
 * Pure HR rules (no database). Dates are Manila calendar days ("YYYY-MM-DD").
 */
import { addDays, addMonths, diffDays, parseYmd, type Ymd } from "@/lib/dates";

/** Labor Code Art. 296: probation may not exceed six months. */
export const MAX_PROBATION_MONTHS = 6;

/** Default probation end: date hired + 6 months − 1 day. */
export function defaultProbationEnd(dateHired: Ymd): Ymd {
  return addDays(addMonths(dateHired, MAX_PROBATION_MONTHS), -1);
}

/** The latest legal probation end date (same as the default). */
export function maxProbationEnd(dateHired: Ymd): Ymd {
  return defaultProbationEnd(dateHired);
}

export function validateProbationEnd(dateHired: Ymd, end: Ymd): string | null {
  if (end < dateHired) return "Probation can't end before the hire date.";
  if (end > maxProbationEnd(dateHired)) {
    return "Probation can't be longer than six months (Labor Code Art. 296). Past that date the employee is regular by law.";
  }
  return null;
}

/** Evaluation reminders at month 3 and month 5, plus the end date itself. */
export function probationMilestones(dateHired: Ymd, end: Ymd) {
  return [
    { key: "month3", label: "Month 3 evaluation", date: addMonths(dateHired, 3) },
    { key: "month5", label: "Month 5 evaluation", date: addMonths(dateHired, 5) },
    { key: "end", label: "Probation ends", date: end },
  ] as const;
}

/** True when probation has ended with no decision: regular by operation of law. */
export function isDeemedRegular(status: string, probationEnd: Ymd | null, today: Ymd): boolean {
  return status === "PROBATIONARY" && probationEnd !== null && today > probationEnd;
}

/** A "do not regularize" notice must be served before probation ends. */
export function validateNonRegularizationNotice(noticeDate: Ymd, probationEnd: Ymd): string | null {
  return noticeDate > probationEnd
    ? "The written notice must be served on or before the last day of probation."
    : null;
}

/**
 * CPPMI employee numbers: year hired + 2-digit sequence ("202540").
 * After 99 hires in a year the sequence widens to 3 digits ("2025100").
 */
export function nextEmployeeNo(year: number, existing: readonly string[]): string {
  const prefix = String(year);
  let max = 0;
  for (const no of existing) {
    if (!no.startsWith(prefix)) continue;
    const seq = Number(no.slice(4));
    if (Number.isInteger(seq) && seq > max) max = seq;
  }
  const next = max + 1;
  return `${prefix}${String(next).padStart(2, "0")}`;
}

/** "3 yrs 2 mos" from hire date to today (or separation date). */
export function tenure(from: Ymd, to: Ymd): { years: number; months: number; label: string } {
  const a = parseYmd(from);
  const b = parseYmd(to);
  let months = (b.year - a.year) * 12 + (b.month - a.month);
  if (b.day < a.day) months -= 1;
  months = Math.max(0, months);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [];
  if (years) parts.push(`${years} yr${years === 1 ? "" : "s"}`);
  if (rest || !years) parts.push(`${rest} mo${rest === 1 ? "" : "s"}`);
  return { years, months: rest, label: parts.join(" ") };
}

export function daysUntil(today: Ymd, date: Ymd): number {
  return diffDays(today, date);
}

/** Daily-equivalent rate in centavos for the minimum-wage check. */
export function dailyEquivalentCentavos(
  basis: "MONTHLY" | "DAILY" | "HOURLY",
  amountCentavos: number,
  divisor = 261,
): number {
  if (basis === "DAILY") return amountCentavos;
  if (basis === "HOURLY") return amountCentavos * 8;
  return Math.round((amountCentavos * 12) / divisor);
}

export const ONBOARDING_TEMPLATE = [
  "Sign employment contract",
  "Submit NBI clearance and medical certificate",
  "Issue company ID and PPE",
  "Safety orientation",
  "SSS, PhilHealth and Pag-IBIG enrolment",
  "Set up payroll bank account (or cash payroll)",
] as const;

export const CLEARANCE_TEMPLATE = [
  "Return company assets (ID, PPE, tools, phone)",
  "Turn over work and documents",
  "Settle accountabilities (cash advance, loans)",
  "Exit interview",
  "Compute final pay",
] as const;
