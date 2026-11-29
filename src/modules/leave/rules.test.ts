import { describe, expect, it } from "vitest";

import { available, carryOver, countLeaveDays, entitlement, monthsOfService, overlaps, silEligible } from "./rules";

const SUN = [7];
const none = new Set<string>();

describe("countLeaveDays", () => {
  it("skips Sundays (rest day)", () => {
    // Mon Jun 8 – Mon Jun 15, 2026 includes Sunday Jun 14
    expect(countLeaveDays({ start: "2026-06-08", end: "2026-06-15", restDays: SUN, holidays: none })).toBe(7);
  });
  it("skips holidays", () => {
    // Jun 12 2026 (Fri) is Independence Day
    expect(countLeaveDays({ start: "2026-06-11", end: "2026-06-13", restDays: SUN, holidays: new Set(["2026-06-12"]) })).toBe(2);
  });
  it("half day", () => {
    expect(countLeaveDays({ start: "2026-06-10", end: "2026-06-10", halfDay: "AM", restDays: SUN, holidays: none })).toBe(0.5);
    expect(countLeaveDays({ start: "2026-06-14", end: "2026-06-14", halfDay: "PM", restDays: SUN, holidays: none })).toBe(0);
    expect(() => countLeaveDays({ start: "2026-06-10", end: "2026-06-11", halfDay: "AM", restDays: SUN, holidays: none })).toThrow();
  });
  it("calendar-day leave counts every day", () => {
    expect(countLeaveDays({ start: "2026-06-01", end: "2026-06-30", restDays: SUN, holidays: new Set(["2026-06-12"]), calendarDays: true })).toBe(30);
  });
  it("end before start is zero", () => {
    expect(countLeaveDays({ start: "2026-06-10", end: "2026-06-09", restDays: SUN, holidays: none })).toBe(0);
  });
});

describe("service and entitlement", () => {
  it("months of service", () => {
    expect(monthsOfService("2025-06-15", "2026-06-14")).toBe(11);
    expect(monthsOfService("2025-06-15", "2026-06-15")).toBe(12);
  });
  it("SIL after one year", () => {
    expect(silEligible("2025-06-15", "2026-06-14")).toBe(false);
    expect(silEligible("2025-06-15", "2026-06-15")).toBe(true);
  });
  it("front-loaded, full year", () => expect(entitlement(15, "2020-03-01", 2026, "FRONT_LOADED", "2026-01-02")).toBe(15));
  it("front-loaded, prorated for a mid-year hire", () => {
    // hired Jul 1 → 6 months (Jul–Dec) → 15 × 6/12 = 7.5
    expect(entitlement(15, "2026-07-01", 2026, "FRONT_LOADED", "2026-07-01")).toBe(7.5);
    // hired Jul 15 → first full month August → 5 months → 6.25 → 6.0
    expect(entitlement(15, "2026-07-15", 2026, "FRONT_LOADED", "2026-07-15")).toBe(6);
  });
  it("monthly accrual", () => {
    expect(entitlement(12, "2020-01-01", 2026, "MONTHLY", "2026-04-10")).toBe(3); // Jan–Mar
    expect(entitlement(12, "2020-01-01", 2026, "MONTHLY", "2027-01-05")).toBe(12);
    expect(entitlement(12, "2027-01-01", 2026, "MONTHLY", "2026-06-01")).toBe(0);
  });
  it("carry-over cap and available balance", () => {
    expect(carryOver(7, 5)).toBe(5);
    expect(carryOver(-1, 5)).toBe(0);
    expect(available({ entitled: 15, carriedOver: 2, adjusted: 1, used: 9, pending: 2, converted: 0 })).toBe(7);
  });
  it("overlap", () => {
    expect(overlaps({ start: "2026-06-01", end: "2026-06-03" }, { start: "2026-06-03", end: "2026-06-05" })).toBe(true);
    expect(overlaps({ start: "2026-06-01", end: "2026-06-02" }, { start: "2026-06-03", end: "2026-06-05" })).toBe(false);
  });
});
