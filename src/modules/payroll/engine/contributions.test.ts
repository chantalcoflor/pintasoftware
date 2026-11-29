import { describe, expect, it } from "vitest";

import { PAGIBIG_2026, PHILHEALTH_2026, TAX_ANNUAL, TAX_MONTHLY, TAX_SEMI_MONTHLY, sss2025Brackets } from "../../../../prisma/seed/rates";

import { pagibigContribution, philhealthContribution, philhealthLegacy, sssContribution, withholdingTax } from "./contributions";

const c = (pesos: number) => Math.round(pesos * 100);
const SSS = sss2025Brackets();

describe("SSS 2025 schedule (table-driven)", () => {
  it.each([
    [0, 0, 0],
    [1, 5_000, 250],
    [4_999.99, 5_000, 250],
    [5_000, 5_000, 250],
    [5_249.99, 5_000, 250],
    [5_250, 5_500, 275],
    [14_720, 14_500, 725],
    [17_620, 17_500, 875],
    [19_749.99, 19_500, 975],
    [19_750, 20_000, 1_000],
    [20_250, 20_500, 1_025],
    [22_600, 22_500, 1_125],
    [22_925, 23_000, 1_150],
    [34_749.99, 34_500, 1_725],
    [34_750, 35_000, 1_750],
    [35_000, 35_000, 1_750],
    [100_000, 35_000, 1_750],
  ])("monthly %s → MSC %s, EE %s", (comp, msc, ee) => {
    const r = sssContribution(c(comp), SSS);
    expect(r.msc).toBe(c(msc));
    expect(r.ee).toBe(c(ee));
    if (comp > 0) expect(r.er).toBe(c(msc * 0.1));
  });
  it("EC is 10 below MSC 15,000 and 30 from 15,000", () => {
    expect(sssContribution(c(14_000), SSS).ec).toBe(c(10));
    expect(sssContribution(c(15_000), SSS).ec).toBe(c(30));
  });
});

describe("PhilHealth 5% (2.5% / 2.5%)", () => {
  it.each([
    [0, 0],
    [8_000, 250], // floor 10,000
    [10_000, 250],
    [22_000, 550],
    [16_100, 402.5],
    [100_000, 2_500],
    [150_000, 2_500], // ceiling 100,000
  ])("basic %s → EE %s", (basic, ee) => {
    const r = philhealthContribution(c(basic), PHILHEALTH_2026);
    expect(r.ee).toBe(c(ee));
    expect(r.ee + r.er).toBe(basic ? c(Math.min(Math.max(basic, 10_000), 100_000) * 0.05) : 0);
  });
  it("legacy formula 4.5% ÷ 2 without floor/ceiling", () => {
    expect(philhealthLegacy(c(15_400), 450)).toBe(c(346.5));
    expect(philhealthLegacy(c(100_000), 450)).toBe(c(2_250));
    expect(philhealthLegacy(0, 450)).toBe(0);
  });
});

describe("Pag-IBIG", () => {
  it.each([
    [0, 0, 0],
    [1_200, 12, 24],
    [1_500, 15, 30], // ≤ 1,500 → EE 1%
    [1_500.01, 30, 30],
    [9_999, 199.98, 199.98],
    [10_000, 200, 200],
    [50_000, 200, 200], // fund salary cap 10,000
  ])("monthly %s → EE %s ER %s", (comp, ee, er) => {
    const r = pagibigContribution(c(comp), PAGIBIG_2026);
    expect(r.ee).toBe(c(ee));
    expect(r.er).toBe(c(er));
  });
});

describe("BIR withholding (TRAIN)", () => {
  it.each([
    [0, 0],
    [10_416, 0],
    [10_417, 0],
    [10_418, 0.15],
    [16_666, 937.35],
    [16_667, 937.5],
    [20_000, 937.5 + 666.6],
    [33_332, 937.5 + 3_333],
    [33_333, 4_270.7],
    [83_332, 4_270.7 + 12_499.75],
    [83_333, 16_770.7],
    [333_333, 91_770.7],
    [400_000, 91_770.7 + 23_333.45],
  ])("semi-monthly taxable %s → %s", (taxable, tax) => {
    expect(withholdingTax(c(taxable), TAX_SEMI_MONTHLY)).toBe(c(tax));
  });
  it("monthly and annual tables", () => {
    expect(withholdingTax(c(20_833), TAX_MONTHLY)).toBe(0);
    expect(withholdingTax(c(30_000), TAX_MONTHLY)).toBe(c(1_375.05));
    expect(withholdingTax(c(250_000), TAX_ANNUAL)).toBe(0);
    expect(withholdingTax(c(500_000), TAX_ANNUAL)).toBe(c(42_500));
  });
});
