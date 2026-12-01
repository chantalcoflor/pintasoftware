import { describe, expect, it } from "vitest";

import { APPLICATOR_KPIS, missingCertifications, overallRating, suggestRating } from "./kpi";

const [sqm, rework, incidents] = APPLICATOR_KPIS as [(typeof APPLICATOR_KPIS)[0], (typeof APPLICATOR_KPIS)[0], (typeof APPLICATOR_KPIS)[0]];

describe("KPI ratings", () => {
  it("rates higher-is-better against the target", () => {
    expect(suggestRating(sqm, 70)).toBe(5);
    expect(suggestRating(sqm, 60)).toBe(4);
    expect(suggestRating(sqm, 52)).toBe(3);
    expect(suggestRating(sqm, 43)).toBe(2);
    expect(suggestRating(sqm, 10)).toBe(1);
    expect(suggestRating(sqm, null)).toBeNull();
  });

  it("rates lower-is-better, including a zero target", () => {
    expect(suggestRating(rework, 2)).toBe(5);
    expect(suggestRating(rework, 5)).toBe(4);
    expect(suggestRating(rework, 6)).toBe(3);
    expect(suggestRating(rework, 20)).toBe(1);
    expect(suggestRating(incidents, 0)).toBe(5);
    expect(suggestRating(incidents, 1)).toBe(1);
  });

  it("averages to a whole overall rating", () => {
    const s = (rating: number | null) => ({ ...sqm, actual: 1, rating });
    expect(overallRating([s(5), s(4), s(4)])).toBe(4);
    expect(overallRating([s(4), s(5)])).toBe(5);
    expect(overallRating([s(null)])).toBeNull();
  });
});

describe("certificates for a job", () => {
  it("lists what a crew member lacks or has let expire", () => {
    const day = new Date("2026-06-01T00:00:00Z");
    const held = [
      { certification: "WORKING_AT_HEIGHTS", expiresOn: new Date("2026-12-31T00:00:00Z") },
      { certification: "CONFINED_SPACE", expiresOn: new Date("2026-05-31T00:00:00Z") },
    ];
    expect(missingCertifications(["WORKING_AT_HEIGHTS", "CONFINED_SPACE", "FIRST_AID"], held, day)).toEqual(["CONFINED_SPACE", "FIRST_AID"]);
    expect(missingCertifications([], held, day)).toEqual([]);
  });
});
