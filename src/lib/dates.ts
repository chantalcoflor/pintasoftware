/**
 * Date helpers. Pinta stores instants in UTC and reasons about calendar days in
 * Asia/Manila (UTC+8, no daylight saving). Calendar days are passed around as
 * "YYYY-MM-DD" strings (`Ymd`) so they never shift with the server's time zone.
 */
import { formatInTimeZone } from "date-fns-tz";

export const MANILA_TZ = "Asia/Manila";
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/** A calendar date in Manila, "YYYY-MM-DD". */
export type Ymd = string;

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isYmd(value: string): value is Ymd {
  const m = YMD_RE.exec(value);
  if (!m) return false;
  const [, y, mo, d] = m.map(Number) as [number, number, number, number];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

export function ymd(year: number, month: number, day: number): Ymd {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseYmd(value: Ymd): { year: number; month: number; day: number } {
  const m = YMD_RE.exec(value);
  if (!m) throw new RangeError(`Not a YYYY-MM-DD date: ${value}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/** Days in a month (month 1–12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The Manila calendar date of an instant. */
export function toManilaYmd(instant: Date = new Date()): Ymd {
  const shifted = new Date(instant.getTime() + MANILA_OFFSET_MS);
  return ymd(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/** The UTC instant of 00:00 Manila time on a calendar date. */
export function manilaStartOfDay(date: Ymd): Date {
  const { year, month, day } = parseYmd(date);
  return new Date(Date.UTC(year, month - 1, day) - MANILA_OFFSET_MS);
}

/** The UTC instant of 23:59:59.999 Manila time on a calendar date. */
export function manilaEndOfDay(date: Ymd): Date {
  return new Date(manilaStartOfDay(addDays(date, 1)).getTime() - 1);
}

/** The UTC instant of a Manila wall-clock time, e.g. ("2026-06-15", "07:00"). */
export function manilaDateTime(date: Ymd, hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(manilaStartOfDay(date).getTime() + ((h ?? 0) * 60 + (m ?? 0)) * 60_000);
}

export function addDays(date: Ymd, days: number): Ymd {
  const { year, month, day } = parseYmd(date);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addMonths(date: Ymd, months: number): Ymd {
  const { year, month, day } = parseYmd(date);
  const total = year * 12 + (month - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return ymd(y, m, Math.min(day, daysInMonth(y, m)));
}

/** 0 = Sunday … 6 = Saturday */
export function dayOfWeek(date: Ymd): number {
  const { year, month, day } = parseYmd(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Whole days from a to b (b − a). */
export function diffDays(a: Ymd, b: Ymd): number {
  return Math.round((manilaStartOfDay(b).getTime() - manilaStartOfDay(a).getTime()) / 86_400_000);
}

/** Inclusive list of dates from start to end. */
export function eachDay(start: Ymd, end: Ymd): Ymd[] {
  const out: Ymd[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function compareYmd(a: Ymd, b: Ymd): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** "Jun 15, 2026" */
export function formatManila(instant: Date | Ymd, pattern = "MMM d, yyyy"): string {
  const d = typeof instant === "string" ? manilaDateTime(instant, "12:00") : instant;
  return formatInTimeZone(d, MANILA_TZ, pattern);
}

// ─────────────────────────────────────────────────────────────────────────────
// Pay periods (CPPMI practice; editable in payroll settings from Stage 7)
//   Cut-off A: 26th of the previous month → 10th, paid on the 15th
//   Cut-off B: 11th → 25th, paid on the 30th (last day of February)
//   A pay date on a Sunday or holiday moves to the previous working day.
// ─────────────────────────────────────────────────────────────────────────────

export type CutoffHalf = "A" | "B";

export interface CutoffRules {
  /** First day of cut-off A, counted in the PREVIOUS month (default 26). */
  aStartDay: number;
  /** Last day of cut-off A (default 10). Cut-off B runs aEndDay+1 … aStartDay−1. */
  aEndDay: number;
  /** Pay day of A in the period's month (default 15). */
  aPayDay: number;
  /** Pay day of B (default 30, capped to the month's last day). */
  bPayDay: number;
}

export const DEFAULT_CUTOFF_RULES: CutoffRules = {
  aStartDay: 26,
  aEndDay: 10,
  aPayDay: 15,
  bPayDay: 30,
};

export interface Cutoff {
  /** "2026-06-A" */
  code: string;
  period: CutoffHalf;
  /** Month the period is named after and paid in. */
  year: number;
  month: number;
  start: Ymd;
  end: Ymd;
  /** Pay date after moving off Sundays and holidays. */
  payDate: Ymd;
  /** Pay date before adjustment. */
  nominalPayDate: Ymd;
}

export interface CutoffOptions {
  rules?: CutoffRules;
  /** Holidays (YYYY-MM-DD) on which nobody is paid; the pay date moves earlier. */
  holidays?: Iterable<Ymd>;
}

/** Move a date back until it is neither a Sunday nor a holiday. */
export function previousWorkingDay(date: Ymd, holidays: ReadonlySet<Ymd>): Ymd {
  let d = date;
  while (dayOfWeek(d) === 0 || holidays.has(d)) d = addDays(d, -1);
  return d;
}

/** The cut-off with the given code-like parts. */
export function cutoffFor(
  year: number,
  month: number,
  period: CutoffHalf,
  options: CutoffOptions = {},
): Cutoff {
  const rules = options.rules ?? DEFAULT_CUTOFF_RULES;
  const holidays = new Set(options.holidays ?? []);
  const last = daysInMonth(year, month);
  let start: Ymd;
  let end: Ymd;
  let nominal: Ymd;
  if (period === "A") {
    const prev = addMonths(ymd(year, month, 1), -1);
    const { year: py, month: pm } = parseYmd(prev);
    // If the previous month is shorter than aStartDay (e.g. 26 is fine, 31 would not be),
    // start on the day after its last day, i.e. the 1st.
    start =
      rules.aStartDay > daysInMonth(py, pm) ? ymd(year, month, 1) : ymd(py, pm, rules.aStartDay);
    end = ymd(year, month, Math.min(rules.aEndDay, last));
    nominal = ymd(year, month, Math.min(rules.aPayDay, last));
  } else {
    start = ymd(year, month, Math.min(rules.aEndDay + 1, last));
    end = ymd(year, month, Math.min(rules.aStartDay - 1, last));
    nominal = ymd(year, month, Math.min(rules.bPayDay, last));
  }
  return {
    code: `${year}-${String(month).padStart(2, "0")}-${period}`,
    period,
    year,
    month,
    start,
    end,
    nominalPayDate: nominal,
    payDate: previousWorkingDay(nominal, holidays),
  };
}

/** The cut-off a work date belongs to. Dates on/after the 26th belong to next month's A. */
export function getCutoff(date: Ymd | Date, options: CutoffOptions = {}): Cutoff {
  const rules = options.rules ?? DEFAULT_CUTOFF_RULES;
  const d = typeof date === "string" ? date : toManilaYmd(date);
  const { year, month, day } = parseYmd(d);
  if (day >= rules.aStartDay) {
    const next = parseYmd(addMonths(ymd(year, month, 1), 1));
    return cutoffFor(next.year, next.month, "A", options);
  }
  if (day <= rules.aEndDay) return cutoffFor(year, month, "A", options);
  return cutoffFor(year, month, "B", options);
}

/** Parse "2026-06-A" into its cut-off. */
export function cutoffFromCode(code: string, options: CutoffOptions = {}): Cutoff {
  const m = /^(\d{4})-(\d{2})-(A|B)$/.exec(code);
  if (!m) throw new RangeError(`Not a cut-off code: ${code}`);
  return cutoffFor(Number(m[1]), Number(m[2]), m[3] as CutoffHalf, options);
}
