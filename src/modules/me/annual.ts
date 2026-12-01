/** Year-to-date and annual totals from released payslips (pure; amounts in centavos). */
export interface SlipTotals {
  grossCentavos: number;
  nonTaxableCentavos: number;
  taxableCentavos: number;
  sssEeCentavos: number;
  philhealthEeCentavos: number;
  pagibigEeCentavos: number;
  withholdingTaxCentavos: number;
  netCentavos: number;
}

export interface AnnualTotals {
  slips: number;
  gross: number;
  nonTaxable: number;
  taxable: number;
  contributions: number;
  tax: number;
  net: number;
  /** 13th month paid in the year; HR applies the exempt ceiling on the signed BIR 2316 */
  thirteenth: number;
}

export function annualTotals(slips: readonly SlipTotals[], thirteenth = 0): AnnualTotals {
  const sum = (f: (s: SlipTotals) => number) => slips.reduce((a, s) => a + f(s), 0);
  return {
    slips: slips.length,
    gross: sum((s) => s.grossCentavos),
    nonTaxable: sum((s) => s.nonTaxableCentavos),
    taxable: sum((s) => s.taxableCentavos),
    contributions: sum((s) => s.sssEeCentavos + s.philhealthEeCentavos + s.pagibigEeCentavos),
    tax: sum((s) => s.withholdingTaxCentavos),
    net: sum((s) => s.netCentavos),
    thirteenth,
  };
}

/** BIR 2316 data opens in December for the current year, and any time for past years. */
export function bir2316Available(year: number, todayYmd: string) {
  const [y, m] = todayYmd.split("-").map(Number) as [number, number];
  return year < y || (year === y && m === 12);
}
