import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonths,
  cutoffFor,
  cutoffFromCode,
  dayOfWeek,
  daysInMonth,
  diffDays,
  eachDay,
  getCutoff,
  isYmd,
  manilaStartOfDay,
  previousWorkingDay,
  toManilaYmd,
} from "./dates";

describe("Manila calendar", () => {
  it("converts instants to Manila dates", () => {
    // 2026-06-14T16:30Z is 00:30 on Jun 15 in Manila
    expect(toManilaYmd(new Date("2026-06-14T16:30:00Z"))).toBe("2026-06-15");
    expect(toManilaYmd(new Date("2026-06-14T15:59:59Z"))).toBe("2026-06-14");
  });
  it("Manila midnight is 16:00 UTC the day before", () => {
    expect(manilaStartOfDay("2026-06-15").toISOString()).toBe("2026-06-14T16:00:00.000Z");
  });
  it("date math", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(diffDays("2026-05-26", "2026-06-10")).toBe(15);
    expect(eachDay("2026-06-11", "2026-06-25")).toHaveLength(15);
    expect(dayOfWeek("2026-06-14")).toBe(0); // Sunday
    expect(isYmd("2026-02-30")).toBe(false);
    expect(isYmd("2026-12-31")).toBe(true);
  });
});

describe("pay periods (A = 26th–10th paid 15th, B = 11th–25th paid 30th)", () => {
  it("June 2026 cut-off A", () => {
    const c = cutoffFor(2026, 6, "A");
    expect(c).toMatchObject({
      code: "2026-06-A",
      start: "2026-05-26",
      end: "2026-06-10",
      nominalPayDate: "2026-06-15",
      payDate: "2026-06-15",
    });
  });
  it("June 2026 cut-off B", () => {
    expect(cutoffFor(2026, 6, "B")).toMatchObject({
      start: "2026-06-11",
      end: "2026-06-25",
      payDate: "2026-06-30",
    });
  });
  it("assigns work dates to cut-offs", () => {
    expect(getCutoff("2026-05-26").code).toBe("2026-06-A");
    expect(getCutoff("2026-05-31").code).toBe("2026-06-A");
    expect(getCutoff("2026-06-10").code).toBe("2026-06-A");
    expect(getCutoff("2026-06-11").code).toBe("2026-06-B");
    expect(getCutoff("2026-06-25").code).toBe("2026-06-B");
    expect(getCutoff("2026-12-27").code).toBe("2027-01-A");
  });
  it("A in January starts Dec 26 of the previous year", () => {
    expect(cutoffFor(2027, 1, "A").start).toBe("2026-12-26");
  });
  it("February B pays on the last day", () => {
    expect(cutoffFor(2026, 2, "B").nominalPayDate).toBe("2026-02-28");
    expect(cutoffFor(2028, 2, "B").nominalPayDate).toBe("2028-02-29");
  });
  it("moves a Sunday pay date to Saturday", () => {
    // Nov 15, 2026 is a Sunday
    expect(cutoffFor(2026, 11, "A").payDate).toBe("2026-11-14");
  });
  it("moves a holiday pay date to the previous working day", () => {
    // Nov 30, 2026 (Bonifacio Day) is a Monday holiday; Nov 29 is Sunday → Nov 28
    expect(cutoffFor(2026, 11, "B", { holidays: ["2026-11-30"] }).payDate).toBe("2026-11-28");
    expect(previousWorkingDay("2026-11-30", new Set(["2026-11-30"]))).toBe("2026-11-28");
  });
  it("uses the instant's Manila date", () => {
    expect(getCutoff(new Date("2026-06-10T16:30:00Z")).code).toBe("2026-06-B");
  });
  it("parses codes", () => {
    expect(cutoffFromCode("2026-06-B").start).toBe("2026-06-11");
    expect(() => cutoffFromCode("2026-6-B")).toThrow();
  });
});
