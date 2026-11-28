/**
 * Money helpers. Every amount in Pinta is an integer number of CENTAVOS (₱1.00 = 100).
 * Never store or add floats. Use these helpers for all rate × quantity math so rounding
 * is always half-up (away from zero) to the centavo, once per line.
 */

const phpFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const plainFormatter = new Intl.NumberFormat("en-PH", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export type Centavos = number;

export function assertCentavos(value: number): asserts value is Centavos {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Money must be an integer number of centavos, got ${value}`);
  }
}

/** 98000 → "₱980.00" */
export function formatPHP(centavos: Centavos): string {
  assertCentavos(centavos);
  return phpFormatter.format(centavos / 100);
}

/** 98000 → "980.00" (no currency sign; for tables and PDFs) */
export function formatAmount(centavos: Centavos): string {
  assertCentavos(centavos);
  return plainFormatter.format(centavos / 100);
}

/** 98000 → "PHP 980.00" (for fonts without the peso glyph) */
export function formatPHPText(centavos: Centavos): string {
  return `PHP ${formatAmount(centavos)}`;
}

/**
 * Round half away from zero to an integer. Works on decimal strings internally so
 * values like 1.005 (which is 1.00499… in binary) still round up.
 */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError(`Cannot round ${value}`);
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  // toPrecision(15) strips binary noise (e.g. 100.49999999999999 → 100.5)
  const cleaned = Number(abs.toPrecision(15));
  return sign * Math.floor(cleaned + 0.5);
}

/** "980.50" / 980.5 → 98050. Accepts up to 2 decimal places (rounds half-up beyond). */
export function pesosToCentavos(pesos: number | string): Centavos {
  const n = typeof pesos === "string" ? Number(pesos.replace(/[₱,\s]|PHP/g, "")) : pesos;
  if (!Number.isFinite(n)) throw new RangeError(`Invalid peso amount: ${pesos}`);
  return roundHalfUp(n * 100);
}

/** 98050 → 980.5 (only for display/export; never for arithmetic) */
export function centavosToPesos(centavos: Centavos): number {
  assertCentavos(centavos);
  return centavos / 100;
}

/**
 * amount × factor, rounded half-up to the centavo. `factor` may be fractional
 * (hours, percentages, multipliers). Example: mulRound(8750, 16 * 1.25) = 175000.
 */
export function mulRound(centavos: Centavos, factor: number): Centavos {
  assertCentavos(centavos);
  return roundHalfUp(centavos * factor);
}

/** Percentage given in basis points (250 = 2.5%), rounded half-up. */
export function percentBps(centavos: Centavos, bps: number): Centavos {
  assertCentavos(centavos);
  return roundHalfUp((centavos * bps) / 10_000);
}

/** a ÷ b rounded half-up (e.g. monthly ÷ 2, annual ÷ 12). */
export function divRound(centavos: Centavos, divisor: number): Centavos {
  assertCentavos(centavos);
  if (divisor === 0) throw new RangeError("Division by zero");
  return roundHalfUp(centavos / divisor);
}

export function sumCentavos(values: readonly Centavos[]): Centavos {
  let total = 0;
  for (const v of values) {
    assertCentavos(v);
    total += v;
  }
  return total;
}

/** Clamp to [min, max]. */
export function clampCentavos(value: Centavos, min: Centavos, max: Centavos): Centavos {
  return Math.min(Math.max(value, min), max);
}

const ONES = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function wordsUnder1000(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (h) parts.push(`${ONES[h]} hundred`);
  if (r >= 20) parts.push(TENS[Math.floor(r / 10)] + (r % 10 ? `-${ONES[r % 10]}` : ""));
  else if (r) parts.push(ONES[r] ?? "");
  return parts.join(" ");
}

/** 888000 → "Eight thousand eight hundred eighty pesos only" (payslip "net in words"). */
export function centavosInWords(centavos: Centavos): string {
  assertCentavos(centavos);
  if (centavos < 0) return `Minus ${centavosInWords(-centavos).toLowerCase()}`;
  const pesos = Math.floor(centavos / 100);
  const cents = centavos % 100;
  const scales = ["", " thousand", " million", " billion"];
  const chunks: string[] = [];
  let n = pesos;
  let i = 0;
  while (n > 0) {
    const chunk = n % 1000;
    if (chunk) chunks.unshift(wordsUnder1000(chunk) + scales[i]);
    n = Math.floor(n / 1000);
    i++;
  }
  let text = (chunks.join(" ") || "zero") + (pesos === 1 ? " peso" : " pesos");
  if (cents) text += ` and ${String(cents).padStart(2, "0")}/100`;
  text += " only";
  return text.charAt(0).toUpperCase() + text.slice(1);
}
