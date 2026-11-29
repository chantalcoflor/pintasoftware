/**
 * Government contributions and withholding tax. Pure functions: every rate comes in
 * as data (ContributionTable / TaxTable rows), never from constants in this file.
 * All money in centavos.
 */
import { percentBps, roundHalfUp } from "@/lib/money";

// ── SSS ──────────────────────────────────────────────────────────────────────

export interface SssBracket {
  /** Monthly compensation range in centavos: min inclusive, max exclusive (null = no cap) */
  min: number;
  max: number | null;
  msc: number;
  ee: number;
  er: number;
  ec: number;
  eeMpf?: number;
  erMpf?: number;
}

export interface SssShare {
  msc: number;
  ee: number;
  er: number;
  ec: number;
}

/** SSS shares for a month's compensation. No compensation → no contribution. */
export function sssContribution(monthlyCompCentavos: number, brackets: readonly SssBracket[]): SssShare {
  if (monthlyCompCentavos <= 0) return { msc: 0, ee: 0, er: 0, ec: 0 };
  const sorted = [...brackets].sort((a, b) => a.min - b.min);
  const hit = sorted.find((b) => monthlyCompCentavos >= b.min && (b.max === null || monthlyCompCentavos < b.max)) ?? sorted.at(-1)!;
  return { msc: hit.msc, ee: hit.ee, er: hit.er, ec: hit.ec };
}

// ── PhilHealth ───────────────────────────────────────────────────────────────

export interface PhilhealthConfig {
  rateBps: number; // 500 = 5% total premium
  floor: number; // centavos
  ceiling: number; // centavos
  eeShareBps: number; // 5000 = employee pays half
}

export interface PhilhealthShare {
  base: number;
  ee: number;
  er: number;
}

/** Premium on the monthly basic salary, clamped to floor/ceiling, split EE/ER. */
export function philhealthContribution(monthlyBasicCentavos: number, cfg: PhilhealthConfig): PhilhealthShare {
  if (monthlyBasicCentavos <= 0) return { base: 0, ee: 0, er: 0 };
  const base = Math.min(Math.max(monthlyBasicCentavos, cfg.floor), cfg.ceiling);
  // EE share is computed directly on the base (2.5% × base, rounded), as in CPPMI's
  // reference script; the employer pays the rest of the rounded total premium.
  const total = percentBps(base, cfg.rateBps);
  const ee = roundHalfUp((base * cfg.rateBps * cfg.eeShareBps) / 10_000 / 10_000);
  return { base, ee, er: total - ee };
}

/** CPPMI's workbook formula (LEGACY mode only): base × rate ÷ 2, no floor or ceiling. */
export function philhealthLegacy(baseCentavos: number, rateBps: number): number {
  return baseCentavos <= 0 ? 0 : roundHalfUp((baseCentavos * rateBps) / 10_000 / 2);
}

// ── Pag-IBIG ─────────────────────────────────────────────────────────────────

export interface PagibigConfig {
  lowThreshold: number; // centavos: EE rate is lower at or below this
  eeLowRateBps: number;
  eeRateBps: number;
  erRateBps: number;
  fundSalaryCap: number; // centavos
}

export function pagibigContribution(monthlyCompCentavos: number, cfg: PagibigConfig): { ee: number; er: number } {
  if (monthlyCompCentavos <= 0) return { ee: 0, er: 0 };
  const base = Math.min(monthlyCompCentavos, cfg.fundSalaryCap);
  const eeRate = monthlyCompCentavos <= cfg.lowThreshold ? cfg.eeLowRateBps : cfg.eeRateBps;
  return { ee: percentBps(base, eeRate), er: percentBps(base, cfg.erRateBps) };
}

// ── Withholding tax ──────────────────────────────────────────────────────────

export interface TaxBracket {
  over: number; // centavos
  upTo: number | null;
  base: number; // centavos
  rateBps: number;
}

/** Tax = base + rate × (taxable − over) for the bracket containing `taxable`. */
export function withholdingTax(taxableCentavos: number, brackets: readonly TaxBracket[]): number {
  if (taxableCentavos <= 0) return 0;
  const sorted = [...brackets].sort((a, b) => a.over - b.over);
  let hit = sorted[0]!;
  for (const b of sorted) if (taxableCentavos > b.over || b.over === 0) hit = b;
  // The 0% bracket covers [0, upTo]; the next bracket starts strictly above `over`.
  if (hit.upTo !== null && taxableCentavos > hit.upTo) hit = sorted.find((b) => b.over >= hit.upTo!) ?? hit;
  return hit.base + roundHalfUp(((taxableCentavos - hit.over) * hit.rateBps) / 10_000);
}
