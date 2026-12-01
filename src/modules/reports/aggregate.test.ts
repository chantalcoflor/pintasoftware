import { describe, expect, it } from "vitest";

import { countBy, funnel, groupSum, margin, median, monthsBetween, pct, sqmOf, tenureBand, turnoverRate, yearsBetween } from "./aggregate";

describe("report helpers", () => {
  it("lists every month in range across a year end", () => {
    expect(monthsBetween("2025-11-15", "2026-02-01")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(monthsBetween("2026-03-01", "2026-03-31")).toEqual(["2026-03"]);
  });

  it("sums centavos by key exactly", () => {
    const rows = groupSum([{ d: "Ops", a: 101 }, { d: "HR", a: 5 }, { d: "Ops", a: 199 }], (r) => r.d, { total: (r) => r.a });
    expect(rows).toEqual([{ key: "Ops", total: 300 }, { key: "HR", total: 5 }]);
    expect(countBy(["a", "b", "a"], (x) => x).get("a")).toBe(2);
  });

  it("computes percentages, turnover and tenure", () => {
    expect(pct(1, 3)).toBe(33.3);
    expect(pct(5, 0)).toBe(0);
    expect(turnoverRate(2, 20, 22)).toBe(9.5);
    expect(yearsBetween("2020-06-15", "2026-06-14")).toBe(5);
    expect(yearsBetween("2020-06-15", "2026-06-15")).toBe(6);
    expect(tenureBand(0)).toBe("Under 1 year");
    expect(tenureBand(3)).toBe("3–5 years");
    expect(tenureBand(12)).toBe("10+ years");
  });

  it("takes medians", () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 10])).toBe(3);
  });

  it("builds a lead funnel", () => {
    expect(funnel(["NEW", "QUOTED", "WON", "LOST", "CONTACTED"])).toEqual([
      { stage: "NEW", reached: 5 },
      { stage: "CONTACTED", reached: 3 },
      { stage: "QUALIFIED", reached: 2 },
      { stage: "QUOTED", reached: 2 },
      { stage: "WON", reached: 1 },
    ]);
  });

  it("computes job margin and m² from reports", () => {
    expect(margin(10_000_000, 7_250_000)).toEqual({ margin: 2_750_000, marginPct: 27.5 });
    expect(margin(0, 100)).toEqual({ margin: -100, marginPct: 0 });
    expect(sqmOf([{ coat: 1, sqm: 40.5 }, { coat: 2, sqm: "20" }])).toBe(60.5);
    expect(sqmOf(null)).toBe(0);
  });
});
