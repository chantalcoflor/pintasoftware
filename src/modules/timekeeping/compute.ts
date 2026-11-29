/**
 * Pure daily timesheet computation (no database).
 * All times are minutes after Manila midnight of the work date (may exceed 1440 for
 * shifts that run past midnight). Night differential window: 22:00–06:00.
 */

export interface Punch {
  /** minutes after Manila midnight of the work date */
  at: number;
  type: "IN" | "OUT" | "BREAK_IN" | "BREAK_OUT";
}

export interface ScheduleDay {
  start: number; // e.g. 7*60
  end: number; // e.g. 16*60
  breakMinutes: number;
  graceMinutes: number;
}

export interface TimesheetInput {
  punches: Punch[];
  schedule: ScheduleDay | null; // null = rest day per schedule
  isHoliday: boolean;
  /** Approved overtime for the day, in minutes (OT is only paid when approved) */
  approvedOtMinutes: number;
  onLeave: boolean;
  onOfficialBusiness: boolean;
}

export interface TimesheetResult {
  firstIn: number | null;
  lastOut: number | null;
  regularMinutes: number;
  otMinutes: number;
  nightMinutes: number;
  lateMinutes: number;
  undertimeMinutes: number;
  isRestDay: boolean;
  isAbsent: boolean;
  exceptions: string[];
}

const overlap = (a1: number, a2: number, b1: number, b2: number) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));

/** Minutes of [from, to) inside 22:00–06:00 night windows. */
export function nightMinutes(from: number, to: number): number {
  let total = 0;
  for (let day = -1440; day <= 2880; day += 1440) {
    total += overlap(from, to, day + 22 * 60, day + 30 * 60);
  }
  return total;
}

/** Pair IN…OUT (breaks inside are subtracted). Unpaired punches become exceptions. */
export function workIntervals(punches: Punch[]): { intervals: Array<[number, number]>; exceptions: string[] } {
  const sorted = [...punches].sort((a, b) => a.at - b.at);
  const intervals: Array<[number, number]> = [];
  const exceptions: string[] = [];
  let open: number | null = null;
  for (const p of sorted) {
    if (p.type === "IN" || p.type === "BREAK_IN") {
      if (open !== null) exceptions.push("Two time-ins in a row");
      open = p.at;
    } else {
      if (open === null) {
        exceptions.push(p.type === "OUT" ? "Time-out without time-in" : "Break without time-in");
        continue;
      }
      if (p.at > open) intervals.push([open, p.at]);
      open = null;
    }
  }
  if (open !== null) exceptions.push("Missing time-out");
  return { intervals, exceptions };
}

export function computeTimesheet(i: TimesheetInput): TimesheetResult {
  const { intervals, exceptions } = workIntervals(i.punches);
  const firstIn = intervals[0]?.[0] ?? i.punches.filter((p) => p.type === "IN").sort((a, b) => a.at - b.at)[0]?.at ?? null;
  const lastOut = intervals.at(-1)?.[1] ?? null;
  const worked = intervals.reduce((s, [a, b]) => s + (b - a), 0);
  const night = intervals.reduce((s, [a, b]) => s + nightMinutes(a, b), 0);
  const restDay = i.schedule === null;

  if (!intervals.length) {
    // Absent = no punches at all on a workday (a lone time-in is a missing-punch exception instead).
    const absent = i.punches.length === 0 && !restDay && !i.isHoliday && !i.onLeave && !i.onOfficialBusiness;
    return { firstIn, lastOut, regularMinutes: 0, otMinutes: 0, nightMinutes: 0, lateMinutes: 0, undertimeMinutes: 0, isRestDay: restDay, isAbsent: absent, exceptions };
  }

  if (restDay) {
    // Rest-day work: up to 8 h regular (paid at rest-day rate), the rest only with approved OT.
    const reg = Math.min(worked, 480);
    const ot = Math.min(Math.max(0, worked - 480), i.approvedOtMinutes);
    if (worked - reg > ot) exceptions.push("Overtime without approval");
    return { firstIn, lastOut, regularMinutes: reg, otMinutes: ot, nightMinutes: night, lateMinutes: 0, undertimeMinutes: 0, isRestDay: true, isAbsent: false, exceptions };
  }

  const s = i.schedule!;
  const scheduled = s.end - s.start - s.breakMinutes;
  // Work counted inside the schedule window, minus the scheduled break.
  const inWindow = intervals.reduce((sum, [a, b]) => sum + overlap(a, b, s.start, s.end), 0);
  const breakTaken = Math.min(s.breakMinutes, inWindow);
  const regular = Math.min(scheduled, Math.max(0, inWindow - breakTaken));
  const rawLate = Math.max(0, (firstIn ?? s.start) - s.start);
  const late = rawLate > s.graceMinutes ? rawLate : 0;
  const undertime = Math.max(0, s.end - (lastOut ?? s.end));
  const outside = worked - inWindow;
  const ot = Math.min(outside, i.approvedOtMinutes);
  if (outside - ot >= 30) exceptions.push("Overtime without approval");
  return {
    firstIn,
    lastOut,
    regularMinutes: regular,
    otMinutes: ot,
    nightMinutes: night,
    lateMinutes: late,
    undertimeMinutes: undertime,
    isRestDay: false,
    isAbsent: false,
    exceptions,
  };
}
