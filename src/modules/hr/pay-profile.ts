/**
 * The payroll engine reads a PayProfile; the 201 record keeps the pay basis and rate HR typed.
 * These keep the two in step when HR hires someone or changes their rate (pure; centavos).
 */
export type Basis = "MONTHLY" | "DAILY" | "HOURLY";

/** Normal hours of work in a day (Labor Code art. 83), used only to turn a daily rate into the hourly rate payroll uses. */
export const NORMAL_HOURS_PER_DAY = 8;

export function payProfileFields(basis: Basis, rateCentavos: number) {
  if (basis === "MONTHLY") return { payBasis: "MONTHLY" as const, monthlySalaryCentavos: rateCentavos, hourlyRateCentavos: null, hourlyRateExact: null, rateNote: null };
  if (basis === "HOURLY") return { payBasis: "HOURLY" as const, monthlySalaryCentavos: null, hourlyRateCentavos: rateCentavos, hourlyRateExact: (rateCentavos / 100).toFixed(4), rateNote: null };
  // Daily-rated: CPPMI computes pay by the hour, so carry the exact hourly equivalent
  const exact = rateCentavos / 100 / NORMAL_HOURS_PER_DAY;
  return {
    payBasis: "HOURLY" as const,
    monthlySalaryCentavos: null,
    hourlyRateCentavos: Math.round(rateCentavos / NORMAL_HOURS_PER_DAY),
    hourlyRateExact: exact.toFixed(4),
    rateNote: `[CONFIRM] From a daily rate of ${(rateCentavos / 100).toFixed(2)} ÷ ${NORMAL_HOURS_PER_DAY} hours.`,
  };
}
