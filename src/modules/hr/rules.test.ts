import { describe, expect, it } from "vitest";

import {
  dailyEquivalentCentavos,
  defaultProbationEnd,
  isDeemedRegular,
  nextEmployeeNo,
  probationMilestones,
  tenure,
  validateNonRegularizationNotice,
  validateProbationEnd,
} from "./rules";

describe("probation end date", () => {
  it.each([
    ["2026-01-15", "2026-07-14"],
    ["2026-08-31", "2027-02-27"], // Feb has no 31st/28th+: Feb 28 − 1
    ["2026-01-01", "2026-06-30"],
    ["2026-03-31", "2026-09-29"],
  ])("hired %s → ends %s", (hired, end) => expect(defaultProbationEnd(hired)).toBe(end));

  it("rejects probation longer than six months", () => {
    expect(validateProbationEnd("2026-01-15", "2026-07-15")).toMatch(/six months/);
    expect(validateProbationEnd("2026-01-15", "2026-07-14")).toBeNull();
    expect(validateProbationEnd("2026-01-15", "2026-04-30")).toBeNull();
    expect(validateProbationEnd("2026-01-15", "2026-01-14")).toMatch(/before/);
  });

  it("milestones at months 3 and 5", () => {
    const m = probationMilestones("2026-01-15", "2026-07-14");
    expect(m.map((x) => x.date)).toEqual(["2026-04-15", "2026-06-15", "2026-07-14"]);
  });

  it("deemed regular after the end date with no decision", () => {
    expect(isDeemedRegular("PROBATIONARY", "2026-07-14", "2026-07-15")).toBe(true);
    expect(isDeemedRegular("PROBATIONARY", "2026-07-14", "2026-07-14")).toBe(false);
    expect(isDeemedRegular("REGULAR", "2026-07-14", "2026-08-01")).toBe(false);
  });

  it("non-regularization notice must be served by the end date", () => {
    expect(validateNonRegularizationNotice("2026-07-14", "2026-07-14")).toBeNull();
    expect(validateNonRegularizationNotice("2026-07-15", "2026-07-14")).toMatch(/on or before/);
  });
});

describe("employee numbers", () => {
  it("year + 2-digit sequence", () => {
    expect(nextEmployeeNo(2026, [])).toBe("202601");
    expect(nextEmployeeNo(2025, ["202539", "202540", "202437"])).toBe("202541");
    expect(nextEmployeeNo(2026, ["202650", "202657", "202540"])).toBe("202658");
  });
  it("widens after 99", () => expect(nextEmployeeNo(2026, ["202699"])).toBe("2026100"));
});

describe("tenure", () => {
  it.each([
    ["2021-11-28", "2026-11-28", "5 yrs"],
    ["2021-11-29", "2026-11-28", "4 yrs 11 mos"],
    ["2026-11-01", "2026-11-28", "0 mos"],
    ["2025-10-15", "2026-11-28", "1 yr 1 mo"],
  ])("%s → %s = %s", (a, b, label) => expect(tenure(a, b).label).toBe(label));
});

describe("daily equivalent", () => {
  it("monthly × 12 / 261", () =>
    expect(dailyEquivalentCentavos("MONTHLY", 2_200_000)).toBe(101_149));
  it("hourly × 8", () => expect(dailyEquivalentCentavos("HOURLY", 7_250)).toBe(58_000));
  it("daily as is", () => expect(dailyEquivalentCentavos("DAILY", 64_500)).toBe(64_500));
});
