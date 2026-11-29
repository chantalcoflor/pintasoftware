import { describe, expect, it } from "vitest";

import { computeTimesheet, nightMinutes, workIntervals, type Punch } from "./compute";

const h = (hh: number, mm = 0) => hh * 60 + mm;
const SCHED = { start: h(7), end: h(16), breakMinutes: 60, graceMinutes: 10 };
const base = { schedule: SCHED, isHoliday: false, approvedOtMinutes: 0, onLeave: false, onOfficialBusiness: false };
const day = (...p: Array<[number, Punch["type"]]>): Punch[] => p.map(([at, type]) => ({ at, type }));

describe("timesheet", () => {
  it("on-time full day = 8 regular hours", () => {
    const r = computeTimesheet({ ...base, punches: day([h(6, 55), "IN"], [h(16, 2), "OUT"]) });
    expect(r).toMatchObject({ regularMinutes: 480, lateMinutes: 0, undertimeMinutes: 0, otMinutes: 0, exceptions: [] });
  });
  it("within the grace period is not late", () => {
    expect(computeTimesheet({ ...base, punches: day([h(7, 10), "IN"], [h(16), "OUT"]) }).lateMinutes).toBe(0);
  });
  it("past the grace period counts all minutes late", () => {
    const r = computeTimesheet({ ...base, punches: day([h(7, 25), "IN"], [h(16), "OUT"]) });
    expect(r.lateMinutes).toBe(25);
    expect(r.regularMinutes).toBe(455);
  });
  it("undertime", () => {
    const r = computeTimesheet({ ...base, punches: day([h(7), "IN"], [h(15), "OUT"]) });
    expect(r.undertimeMinutes).toBe(60);
    expect(r.regularMinutes).toBe(420);
  });
  it("overtime only when approved", () => {
    const punches = day([h(7), "IN"], [h(19), "OUT"]);
    const unapproved = computeTimesheet({ ...base, punches });
    expect(unapproved.otMinutes).toBe(0);
    expect(unapproved.exceptions).toContain("Overtime without approval");
    expect(computeTimesheet({ ...base, punches, approvedOtMinutes: 120 }).otMinutes).toBe(120);
  });
  it("night differential minutes (22:00–06:00)", () => {
    expect(nightMinutes(h(20), h(23))).toBe(60);
    expect(nightMinutes(h(4), h(8))).toBe(120);
    expect(nightMinutes(h(21), h(24 + 7))).toBe(480);
  });
  it("missing time-out is an exception", () => {
    const r = computeTimesheet({ ...base, punches: day([h(7), "IN"]) });
    expect(r.exceptions).toContain("Missing time-out");
    // A lone time-in means they came to work: not absent, but no paid hours until corrected.
    expect(r.isAbsent).toBe(false);
    expect(r.regularMinutes).toBe(0);
  });
  it("absent with no punches on a workday, not on leave or holiday", () => {
    expect(computeTimesheet({ ...base, punches: [] }).isAbsent).toBe(true);
    expect(computeTimesheet({ ...base, punches: [], onLeave: true }).isAbsent).toBe(false);
    expect(computeTimesheet({ ...base, punches: [], isHoliday: true }).isAbsent).toBe(false);
    expect(computeTimesheet({ ...base, punches: [], onOfficialBusiness: true }).isAbsent).toBe(false);
  });
  it("rest-day work", () => {
    const r = computeTimesheet({ ...base, schedule: null, punches: day([h(8), "IN"], [h(18), "OUT"]), approvedOtMinutes: 60 });
    expect(r).toMatchObject({ isRestDay: true, regularMinutes: 480, otMinutes: 60 });
    expect(r.exceptions).toContain("Overtime without approval");
  });
  it("pairs breaks", () => {
    const { intervals } = workIntervals(day([h(7), "IN"], [h(11), "BREAK_OUT"], [h(12), "BREAK_IN"], [h(16), "OUT"]));
    expect(intervals).toEqual([
      [h(7), h(11)],
      [h(12), h(16)],
    ]);
    const r = computeTimesheet({ ...base, punches: day([h(7), "IN"], [h(11), "BREAK_OUT"], [h(12), "BREAK_IN"], [h(16), "OUT"]) });
    expect(r.regularMinutes).toBe(420);
  });
});
