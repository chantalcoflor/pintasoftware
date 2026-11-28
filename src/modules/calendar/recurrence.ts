/**
 * Recurrence helpers. Events store an RRULE body without DTSTART
 * ("FREQ=WEEKLY;INTERVAL=1"); the event's own start is the DTSTART.
 * Manila has no daylight saving, so stepping in UTC keeps the Manila wall time.
 */
import { RRule, rrulestr } from "rrule";

export type Recurrence = "NONE" | "DAILY" | "WEEKLY" | "MONTHLY";

export function recurrenceToRrule(rec: Recurrence, until?: Date | null): string | null {
  if (rec === "NONE") return null;
  const freq = rec === "DAILY" ? RRule.DAILY : rec === "WEEKLY" ? RRule.WEEKLY : RRule.MONTHLY;
  const rule = new RRule({ freq, interval: 1, ...(until ? { until } : {}) });
  return rule.toString().replace(/^RRULE:/, "");
}

export function rruleToRecurrence(rrule: string | null | undefined): Recurrence {
  if (!rrule) return "NONE";
  if (/FREQ=DAILY/.test(rrule)) return "DAILY";
  if (/FREQ=WEEKLY/.test(rrule)) return "WEEKLY";
  if (/FREQ=MONTHLY/.test(rrule)) return "MONTHLY";
  return "NONE";
}

/**
 * Occurrence start instants of a recurring event that overlap [rangeStart, rangeEnd).
 * `durationMs` lets occurrences that started before the range but still run count.
 */
export function expandOccurrences(
  rrule: string,
  dtstart: Date,
  durationMs: number,
  rangeStart: Date,
  rangeEnd: Date,
  limit = 500,
): Date[] {
  const rule = rrulestr(rrule, { dtstart });
  const from = new Date(rangeStart.getTime() - durationMs);
  return rule
    .between(from, rangeEnd, true)
    .slice(0, limit)
    .filter((d) => d.getTime() + durationMs > rangeStart.getTime());
}
