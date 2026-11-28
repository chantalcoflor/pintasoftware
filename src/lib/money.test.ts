import { describe, expect, it } from "vitest";

import {
  centavosInWords,
  divRound,
  formatAmount,
  formatPHP,
  mulRound,
  pesosToCentavos,
  percentBps,
  roundHalfUp,
  sumCentavos,
} from "./money";

describe("roundHalfUp", () => {
  it.each([
    [0.5, 1],
    [1.5, 2],
    [2.5, 3],
    [-0.5, -1],
    [1.4999, 1],
    [100.49999999999999, 101], // binary noise of 100.5
    [0, 0],
  ])("%s → %s", (input, expected) => expect(roundHalfUp(input)).toBe(expected));
});

describe("pesosToCentavos", () => {
  it.each([
    [980, 98000],
    ["980.50", 98050],
    ["₱1,234.56", 123456],
    [1.005, 101],
    [0.015, 2],
    ["PHP 8,880.00", 888000],
  ])("%s → %s", (input, expected) => expect(pesosToCentavos(input)).toBe(expected));

  it("rejects garbage", () => expect(() => pesosToCentavos("abc")).toThrow());
});

describe("formatting", () => {
  it("formats pesos", () => {
    expect(formatPHP(888000)).toBe("₱8,880.00");
    expect(formatAmount(123456789)).toBe("1,234,567.89");
  });
  it("rejects fractional centavos", () => expect(() => formatPHP(1.5)).toThrow());
});

describe("arithmetic", () => {
  it("hours × rate (REOLA basic, 88 h × ₱87.50)", () => expect(mulRound(8750, 88)).toBe(770000));
  it("OT 16 h × 1.25 × ₱87.50", () => expect(mulRound(8750, 16 * 1.25)).toBe(175000));
  it("PhilHealth 2.5% of ₱16,100", () => expect(percentBps(1610000, 250)).toBe(40250));
  it("legacy PhilHealth 2.25% of ₱15,400", () => expect(percentBps(1540000, 225)).toBe(34650));
  it("monthly ÷ 2", () => expect(divRound(2200000, 2)).toBe(1100000));
  it("half-up on .5 centavo", () => expect(percentBps(1, 5000)).toBe(1));
  it("sums", () => expect(sumCentavos([100, 250, -50])).toBe(300));
});

describe("centavosInWords", () => {
  it.each([
    [888000, "Eight thousand eight hundred eighty pesos only"],
    [100, "One peso only"],
    [1066466, "Ten thousand six hundred sixty-four pesos and 66/100 only"],
    [0, "Zero pesos only"],
    [123456700, "One million two hundred thirty-four thousand five hundred sixty-seven pesos only"],
  ])("%s", (c, words) => expect(centavosInWords(c)).toBe(words));
});
