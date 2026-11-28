import { describe, expect, it } from "vitest";

import { expandOccurrences, recurrenceToRrule, rruleToRecurrence } from "./recurrence";

describe("recurrence", () => {
  it("round-trips the simple options", () => {
    for (const r of ["DAILY", "WEEKLY", "MONTHLY"] as const) {
      expect(rruleToRecurrence(recurrenceToRrule(r))).toBe(r);
    }
    expect(recurrenceToRrule("NONE")).toBeNull();
  });
  it("expands weekly occurrences inside a range, keeping Manila wall time", () => {
    // Mondays 08:00 Manila = 00:00 UTC
    const start = new Date("2026-06-01T00:00:00Z");
    const occ = expandOccurrences(
      "FREQ=WEEKLY;INTERVAL=1",
      start,
      3_600_000,
      new Date("2026-06-10T00:00:00Z"),
      new Date("2026-06-30T00:00:00Z"),
    );
    expect(occ.map((d) => d.toISOString())).toEqual([
      "2026-06-15T00:00:00.000Z",
      "2026-06-22T00:00:00.000Z",
      "2026-06-29T00:00:00.000Z",
    ]);
  });
  it("includes an occurrence that started before the range but overlaps it", () => {
    const start = new Date("2026-06-01T00:00:00Z");
    const occ = expandOccurrences(
      "FREQ=DAILY",
      start,
      2 * 3_600_000,
      new Date("2026-06-03T01:00:00Z"),
      new Date("2026-06-03T05:00:00Z"),
    );
    expect(occ.map((d) => d.toISOString())).toEqual(["2026-06-03T00:00:00.000Z"]);
  });
  it("respects UNTIL", () => {
    const rule = recurrenceToRrule("DAILY", new Date("2026-06-03T00:00:00Z"))!;
    const occ = expandOccurrences(
      rule,
      new Date("2026-06-01T00:00:00Z"),
      1,
      new Date("2026-05-01T00:00:00Z"),
      new Date("2026-07-01T00:00:00Z"),
    );
    expect(occ).toHaveLength(3);
  });
});
