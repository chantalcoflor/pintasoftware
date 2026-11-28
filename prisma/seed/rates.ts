/**
 * Appendix A payroll rates (as of November 2026). Re-check each against the
 * agency's circular before the first live run; add a new row with a new
 * effective date when a rate changes. All money in centavos.
 */

export interface SssBracket {
  /** Monthly compensation range (centavos, inclusive min, exclusive max; null = no cap) */
  min: number;
  max: number | null;
  msc: number;
  ee: number;
  er: number;
  ec: number;
  /** Part of the shares that goes to the MPF (WISP) when MSC > ₱20,000 */
  eeMpf: number;
  erMpf: number;
}

/** SSS 2025 schedule: 15% of MSC (EE 5%, ER 10% + EC), MSC ₱5,000–₱35,000 in ₱500 steps. */
export function sss2025Brackets(): SssBracket[] {
  const out: SssBracket[] = [];
  for (let msc = 5_000; msc <= 35_000; msc += 500) {
    const min = msc === 5_000 ? 0 : (msc - 250) * 100;
    const max = msc === 35_000 ? null : (msc + 250) * 100;
    const mscC = msc * 100;
    const ee = Math.round(mscC * 0.05);
    const er = Math.round(mscC * 0.1);
    const mpfBase = Math.max(0, msc - 20_000) * 100;
    out.push({
      min,
      max,
      msc: mscC,
      ee,
      er,
      ec: msc < 15_000 ? 1_000 : 3_000,
      eeMpf: Math.round(mpfBase * 0.05),
      erMpf: Math.round(mpfBase * 0.1),
    });
  }
  return out;
}

export const PHILHEALTH_2026 = {
  rateBps: 500,
  floor: 1_000_000,
  ceiling: 10_000_000,
  eeShareBps: 5_000,
};

export const PAGIBIG_2026 = {
  lowThreshold: 150_000,
  eeLowRateBps: 100,
  eeRateBps: 200,
  erRateBps: 200,
  fundSalaryCap: 1_000_000,
};

export interface TaxBracket {
  over: number;
  upTo: number | null;
  base: number;
  rateBps: number;
}

const b = (over: number, upTo: number | null, base: number, ratePct: number): TaxBracket => ({
  over: Math.round(over * 100),
  upTo: upTo === null ? null : Math.round(upTo * 100),
  base: Math.round(base * 100),
  rateBps: ratePct * 100,
});

/** TRAIN, RR 11-2018 Annex E, effective 1 Jan 2023. */
export const TAX_SEMI_MONTHLY: TaxBracket[] = [
  b(0, 10_417, 0, 0),
  b(10_417, 16_667, 0, 15),
  b(16_667, 33_333, 937.5, 20),
  b(33_333, 83_333, 4_270.7, 25),
  b(83_333, 333_333, 16_770.7, 30),
  b(333_333, null, 91_770.7, 35),
];

export const TAX_MONTHLY: TaxBracket[] = [
  b(0, 20_833, 0, 0),
  b(20_833, 33_333, 0, 15),
  b(33_333, 66_667, 1_875, 20),
  b(66_667, 166_667, 8_541.8, 25),
  b(166_667, 666_667, 33_541.8, 30),
  b(666_667, null, 183_541.8, 35),
];

export const TAX_ANNUAL: TaxBracket[] = [
  b(0, 250_000, 0, 0),
  b(250_000, 400_000, 0, 15),
  b(400_000, 800_000, 22_500, 20),
  b(800_000, 2_000_000, 102_500, 25),
  b(2_000_000, 8_000_000, 402_500, 30),
  b(8_000_000, null, 2_202_500, 35),
];

type DayType =
  | "ORDINARY"
  | "REST_DAY"
  | "SPECIAL"
  | "SPECIAL_REST_DAY"
  | "REGULAR_HOLIDAY"
  | "REGULAR_HOLIDAY_REST_DAY"
  | "DOUBLE_HOLIDAY"
  | "DOUBLE_HOLIDAY_REST_DAY"
  | "SPECIAL_WORKING";

/** DOLE multipliers (first 8 hours, overtime hour) in basis points. */
export const PREMIUMS: Array<{
  dayType: DayType;
  regular: number;
  overtime: number;
  unworked: number;
}> = [
  { dayType: "ORDINARY", regular: 10_000, overtime: 12_500, unworked: 0 },
  { dayType: "REST_DAY", regular: 13_000, overtime: 16_900, unworked: 0 },
  { dayType: "SPECIAL", regular: 13_000, overtime: 16_900, unworked: 0 },
  { dayType: "SPECIAL_REST_DAY", regular: 15_000, overtime: 19_500, unworked: 0 },
  { dayType: "REGULAR_HOLIDAY", regular: 20_000, overtime: 26_000, unworked: 10_000 },
  { dayType: "REGULAR_HOLIDAY_REST_DAY", regular: 26_000, overtime: 33_800, unworked: 10_000 },
  { dayType: "DOUBLE_HOLIDAY", regular: 30_000, overtime: 39_000, unworked: 20_000 },
  { dayType: "DOUBLE_HOLIDAY_REST_DAY", regular: 39_000, overtime: 50_700, unworked: 20_000 },
  { dayType: "SPECIAL_WORKING", regular: 10_000, overtime: 12_500, unworked: 0 },
];
/** Night differential: +10% of the applicable hourly rate, 10 PM–6 AM. */
export const NIGHT_DIFF_BPS = 1_000;
