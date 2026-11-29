/**
 * Pure leave rules (no database). Dates are Manila calendar days "YYYY-MM-DD".
 * Weekdays are ISO: 1 = Monday … 7 = Sunday.
 */
import { addMonths, dayOfWeek, eachDay, parseYmd, type Ymd } from "@/lib/dates";

export const isoWeekday = (d: Ymd) => ((dayOfWeek(d) + 6) % 7) + 1;

export interface CountInput {
  start: Ymd;
  end: Ymd;
  halfDay?: "AM" | "PM" | null;
  /** ISO weekdays that are rest days for the employee (CPPMI default: Sunday = 7) */
  restDays: readonly number[];
  holidays: ReadonlySet<Ymd>;
  /** Maternity / special leave for women count calendar days */
  calendarDays?: boolean;
}

/** Leave days charged for a request: working days only (unless calendar days), half day = 0.5. */
export function countLeaveDays(i: CountInput): number {
  if (i.end < i.start) return 0;
  const days = eachDay(i.start, i.end);
  const charged = i.calendarDays ? days.length : days.filter((d) => !i.restDays.includes(isoWeekday(d)) && !i.holidays.has(d)).length;
  if (i.halfDay) {
    if (i.start !== i.end) throw new RangeError("A half-day leave must start and end on the same day.");
    return charged ? 0.5 : 0;
  }
  return charged;
}

/** Whole months of service from hire date to `asOf`. */
export function monthsOfService(hired: Ymd, asOf: Ymd): number {
  const a = parseYmd(hired);
  const b = parseYmd(asOf);
  let m = (b.year - a.year) * 12 + (b.month - a.month);
  if (b.day < a.day) m--;
  return Math.max(0, m);
}

/** SIL (Labor Code Art. 95) needs one year of service. */
export function silEligible(hired: Ymd, asOf: Ymd): boolean {
  return monthsOfService(hired, asOf) >= 12;
}

export type Accrual = "FRONT_LOADED" | "MONTHLY";

/** Round down to the nearest half day (leave is granted in 0.5 steps). */
const half = (n: number) => Math.floor(n * 2 + 1e-9) / 2;

/**
 * Entitlement for `year` as of `asOf`.
 * FRONT_LOADED: full days at the start of the year, prorated by remaining months for hires
 * during the year. MONTHLY: days/12 per completed month of the year that the employee worked.
 */
export function entitlement(daysPerYear: number, hired: Ymd, year: number, accrual: Accrual, asOf: Ymd): number {
  const h = parseYmd(hired);
  if (h.year > year) return 0;
  const startMonth = h.year === year ? h.month + (h.day > 1 ? 1 : 0) : 1; // first full month employed
  if (accrual === "FRONT_LOADED") {
    const months = Math.max(0, 13 - startMonth);
    return half((daysPerYear * months) / 12);
  }
  const a = parseYmd(asOf);
  const lastFullMonth = a.year > year ? 12 : a.month - 1;
  const months = Math.max(0, lastFullMonth - startMonth + 1);
  return half((daysPerYear * Math.min(months, 12)) / 12);
}

/** Unused days carried into next year, capped. */
export function carryOver(available: number, cap: number): number {
  return Math.max(0, Math.min(available, cap));
}

export interface BalanceLike {
  entitled: number;
  carriedOver: number;
  adjusted: number;
  used: number;
  pending: number;
  converted: number;
}

export function available(b: BalanceLike): number {
  return b.entitled + b.carriedOver + b.adjusted - b.used - b.pending - b.converted;
}

/** Dates in [start, end] that overlap another request's range. */
export function overlaps(a: { start: Ymd; end: Ymd }, b: { start: Ymd; end: Ymd }): boolean {
  return a.start <= b.end && b.start <= a.end;
}

/** First day of the month after `d` (used for monthly accrual boundaries). */
export const nextMonthStart = (d: Ymd) => {
  const { year, month } = parseYmd(addMonths(d, 1));
  return `${year}-${String(month).padStart(2, "0")}-01`;
};
