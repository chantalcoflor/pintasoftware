import { describe, expect, it } from "vitest";

import { payProfileFields } from "./pay-profile";

describe("pay profile from the 201 rate", () => {
  it("keeps a monthly salary as monthly", () => {
    expect(payProfileFields("MONTHLY", 2_500_000)).toMatchObject({ payBasis: "MONTHLY", monthlySalaryCentavos: 2_500_000, hourlyRateCentavos: null });
  });
  it("keeps an hourly rate exact", () => {
    expect(payProfileFields("HOURLY", 8_125)).toMatchObject({ payBasis: "HOURLY", hourlyRateCentavos: 8_125, hourlyRateExact: "81.2500" });
  });
  it("turns a daily rate into the exact hourly equivalent, rounding half-up to the centavo", () => {
    const p = payProfileFields("DAILY", 69_500);
    expect(p).toMatchObject({ payBasis: "HOURLY", hourlyRateCentavos: 8_688, hourlyRateExact: "86.8750" });
    expect(p.rateNote).toContain("[CONFIRM]");
  });
});
