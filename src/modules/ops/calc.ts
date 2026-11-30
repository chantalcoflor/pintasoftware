/**
 * Engineering, production and inventory rules as pure functions (unit-tested).
 * Money in centavos; quantities are plain numbers (stock uses 3 decimals).
 */
import { roundHalfUp } from "@/lib/money";

// ── Coverage ────────────────────────────────────────────────────────────────

/** Units of paint needed: area × coats ÷ coverage per unit, rounded up to whole units. */
export function unitsNeeded(areaSqm: number, coats: number, coverageSqmPerUnit: number | null | undefined): number | null {
  if (!coverageSqmPerUnit || coverageSqmPerUnit <= 0 || areaSqm <= 0 || coats <= 0) return null;
  const exact = (areaSqm * coats) / coverageSqmPerUnit;
  return Math.ceil(Math.round(exact * 1e6) / 1e6);
}

// ── Quotations ──────────────────────────────────────────────────────────────

export const lineTotal = (qty: number, unitPriceCentavos: number) => roundHalfUp(qty * unitPriceCentavos);

export interface QuoteTotals {
  subtotalCentavos: number;
  discountCentavos: number;
  vatCentavos: number;
  totalCentavos: number;
}

/**
 * Same rule as the website's computeTotals (coverallwebsite src/lib/checkout/rules.ts):
 * inclusive → VAT is the inclusive share taxable × rate ÷ (1 + rate); exclusive → added on top.
 * The discount comes off before VAT.
 */
export function quotationTotals(lineTotals: number[], discountCentavos: number, vat: { mode: "INCLUSIVE" | "EXCLUSIVE"; rateBps: number }): QuoteTotals {
  const subtotal = lineTotals.reduce((s, x) => s + x, 0);
  const discount = Math.min(Math.max(0, discountCentavos), subtotal);
  const taxable = subtotal - discount;
  if (vat.mode === "INCLUSIVE") {
    const v = Math.round((taxable * vat.rateBps) / (10_000 + vat.rateBps));
    return { subtotalCentavos: subtotal, discountCentavos: discount, vatCentavos: v, totalCentavos: taxable };
  }
  const v = Math.round((taxable * vat.rateBps) / 10_000);
  return { subtotalCentavos: subtotal, discountCentavos: discount, vatCentavos: v, totalCentavos: taxable + v };
}

/** Discounts above the threshold (default 10%, [CONFIRM]) need Admin approval. */
export function discountNeedsApproval(discountCentavos: number, subtotalCentavos: number, thresholdBps = 1000) {
  if (discountCentavos <= 0 || subtotalCentavos <= 0) return false;
  return discountCentavos * 10_000 > subtotalCentavos * thresholdBps;
}

/** QTN-YYYYMMDD-#### and revisions QTN-…-R1, R2 … */
export function quotationNumber(ymd: string, seq: number, revision = 0) {
  const base = `QTN-${ymd.replace(/-/g, "")}-${String(seq).padStart(4, "0")}`;
  return revision ? `${base}-R${revision}` : base;
}

// ── Stock ───────────────────────────────────────────────────────────────────

export const q3 = (n: number) => Math.round(n * 1000) / 1000;

export class StockError extends Error {}

/** Stock never goes negative unless an override is given (with approval). */
export function assertCanIssue(onHand: number, qty: number, override = false) {
  if (qty <= 0) throw new StockError("Enter a quantity above zero.");
  if (q3(onHand - qty) < 0 && !override) throw new StockError(`Only ${q3(onHand)} on hand; issuing ${q3(qty)} would go negative.`);
}

export interface CostLayer {
  id: string;
  qtyRemaining: number;
  unitCostCentavos: number;
}

/** Take `qty` from the oldest layers first. Returns the cost and the per-layer draws. */
export function fifoConsume(layers: CostLayer[], qty: number, fallbackUnitCost = 0) {
  let left = q3(qty);
  let cost = 0;
  const draws: Array<{ id: string; qty: number }> = [];
  for (const l of layers) {
    if (left <= 0) break;
    const take = q3(Math.min(l.qtyRemaining, left));
    if (take <= 0) continue;
    draws.push({ id: l.id, qty: take });
    cost += roundHalfUp(take * l.unitCostCentavos);
    left = q3(left - take);
  }
  // Issued beyond the layers (override): value at the standard cost
  if (left > 0) cost += roundHalfUp(left * fallbackUnitCost);
  return { costCentavos: cost, draws, uncovered: left };
}

/** Low stock: at or below the reorder point (and a reorder point is set). */
export const isLowStock = (onHand: number, reorderPoint: number) => reorderPoint > 0 && onHand <= reorderPoint;

/** Count variance: counted − system. */
export const countVariance = (system: number, counted: number) => q3(counted - system);

/** Adjustments worth more than the threshold need Admin approval. */
export const adjustmentNeedsApproval = (qty: number, unitCostCentavos: number, thresholdCentavos = 500_000) => Math.abs(roundHalfUp(qty * unitCostCentavos)) > thresholdCentavos;

// ── Production ──────────────────────────────────────────────────────────────

/** BOM materials scaled to a planned batch: line qty × planned ÷ batch size. */
export function scaleBom(lines: Array<{ stockItemId: string; qty: number }>, batchSize: number, planned: number) {
  if (batchSize <= 0) throw new StockError("The BOM batch size must be above zero.");
  return lines.map((l) => ({ stockItemId: l.stockItemId, qty: q3((l.qty * planned) / batchSize) }));
}

/** B-YYYYMMDD-## */
export const batchNumber = (ymd: string, seq: number) => `B-${ymd.replace(/-/g, "")}-${String(seq).padStart(2, "0")}`;

/** Suggested batches: demand − on hand − already planned, never below zero. */
export function suggestedQty(demand: number, onHand: number, planned: number) {
  return Math.max(0, q3(demand - onHand - planned));
}

// ── Jobs ────────────────────────────────────────────────────────────────────

export interface JobCostInput {
  materialsCentavos: number;
  labor: Array<{ hours: number; hourlyRateCentavos: number }>;
  otherCentavos: number;
  contractCentavos: number | null;
}

export function jobCosting(i: JobCostInput) {
  const labor = i.labor.reduce((s, l) => s + roundHalfUp(l.hours * l.hourlyRateCentavos), 0);
  const total = i.materialsCentavos + labor + i.otherCentavos;
  const margin = i.contractCentavos === null ? null : i.contractCentavos - total;
  const marginBps = i.contractCentavos ? Math.round(((margin ?? 0) * 10_000) / i.contractCentavos) : null;
  return { materialsCentavos: i.materialsCentavos, laborCentavos: labor, otherCentavos: i.otherCentavos, totalCostCentavos: total, marginCentavos: margin, marginBps };
}

/** JO-YYYY-#### and INS-YYYY-#### */
export const yearNumber = (prefix: string, year: string | number, seq: number) => `${prefix}-${year}-${String(seq).padStart(4, "0")}`;

/** Warranty end = start + years (same calendar day; Feb 29 → Feb 28). */
export function warrantyEnd(startYmd: string, years: number) {
  const [y, m, d] = startYmd.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return `${y + years}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** Inclusive date ranges overlap. */
export const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) => a.start <= b.end && b.start <= a.end;

export interface CrewCheck {
  employeeId: string;
  name: string;
  leaves: Array<{ start: string; end: string }>;
  jobs: Array<{ number: string; start: string; end: string }>;
}

/** Warnings when a crew member is on approved leave or on another job in the window. */
export function crewConflicts(window: { start: string; end: string }, crew: CrewCheck[]) {
  const out: string[] = [];
  for (const c of crew) {
    if (c.leaves.some((l) => overlaps(l, window))) out.push(`${c.name} is on approved leave during this job.`);
    for (const j of c.jobs) if (overlaps(j, window)) out.push(`${c.name} is already on ${j.number} on overlapping days.`);
  }
  return out;
}

/** Progress from per-coat sqm done vs area × coats. */
export function progressFromSqm(done: Array<{ coat: number; sqm: number }>, areaSqm: number, coats: number) {
  if (areaSqm <= 0 || coats <= 0) return 0;
  const total = done.reduce((s, d) => s + Math.min(d.sqm, areaSqm), 0);
  return Math.min(100, Math.round((total / (areaSqm * coats)) * 100));
}
