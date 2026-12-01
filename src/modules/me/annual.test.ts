import { describe, expect, it } from "vitest";

import { annualTotals, bir2316Available, type SlipTotals } from "./annual";

const slip = (gross: number, tax: number): SlipTotals => ({
  grossCentavos: gross,
  nonTaxableCentavos: 50_000,
  taxableCentavos: gross - 50_000,
  sssEeCentavos: 25_000,
  philhealthEeCentavos: 12_500,
  pagibigEeCentavos: 10_000,
  withholdingTaxCentavos: tax,
  netCentavos: gross - 47_500 - tax,
});

describe("annualTotals", () => {
  it("sums released payslips to the centavo", () => {
    const t = annualTotals([slip(1_500_000, 12_345), slip(1_500_001, 12_346)]);
    expect(t).toMatchObject({ slips: 2, gross: 3_000_001, nonTaxable: 100_000, taxable: 2_900_001, contributions: 95_000, tax: 24_691 });
    expect(t.net).toBe(3_000_001 - 95_000 - 24_691);
  });

  it("carries the 13th month separately", () => {
    expect(annualTotals([slip(100, 0)], 9_500_000).thirteenth).toBe(9_500_000);
  });

  it("is empty with no payslips", () => {
    expect(annualTotals([])).toMatchObject({ slips: 0, gross: 0, tax: 0 });
  });
});

describe("bir2316Available", () => {
  it("opens in December and for past years", () => {
    expect(bir2316Available(2026, "2026-11-30")).toBe(false);
    expect(bir2316Available(2026, "2026-12-01")).toBe(true);
    expect(bir2316Available(2025, "2026-03-01")).toBe(true);
    expect(bir2316Available(2027, "2026-12-01")).toBe(false);
  });
});
