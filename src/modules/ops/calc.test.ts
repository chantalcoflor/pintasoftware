import { describe, expect, it } from "vitest";

import {
  StockError,
  adjustmentNeedsApproval,
  assertCanIssue,
  batchNumber,
  countVariance,
  crewConflicts,
  discountNeedsApproval,
  fifoConsume,
  isLowStock,
  jobCosting,
  lineTotal,
  progressFromSqm,
  quotationNumber,
  quotationTotals,
  scaleBom,
  suggestedQty,
  unitsNeeded,
  warrantyEnd,
} from "./calc";

const c = (p: number) => Math.round(p * 100);

describe("coverage", () => {
  it.each([
    [120, 2, 30, 8], // 240 / 30 = 8 exactly
    [100, 2, 30, 7], // 6.67 → 7
    [1, 1, 30, 1],
    [90, 3, 30, 9],
    [0, 2, 30, null],
    [100, 2, null, null],
    [100, 2, 0, null],
  ])("%s m² × %s coats ÷ %s m²/unit → %s", (area, coats, cov, want) => expect(unitsNeeded(area, coats, cov)).toBe(want));
});

describe("quotation VAT matches the website's computeTotals", () => {
  it("inclusive: VAT is the inclusive share", () => {
    expect(quotationTotals([c(4_400), c(500)], 0, { mode: "INCLUSIVE", rateBps: 1200 })).toEqual({ subtotalCentavos: c(4_900), discountCentavos: 0, vatCentavos: c(525), totalCentavos: c(4_900) });
  });
  it("exclusive: VAT added on top", () => {
    expect(quotationTotals([c(10_000)], 0, { mode: "EXCLUSIVE", rateBps: 1200 })).toEqual({ subtotalCentavos: c(10_000), discountCentavos: 0, vatCentavos: c(1_200), totalCentavos: c(11_200) });
  });
  it("discount comes off before VAT, capped at the subtotal", () => {
    expect(quotationTotals([c(11_200)], c(1_120), { mode: "INCLUSIVE", rateBps: 1200 })).toMatchObject({ totalCentavos: c(10_080), vatCentavos: c(1_080) });
    expect(quotationTotals([c(100)], c(500), { mode: "EXCLUSIVE", rateBps: 1200 }).totalCentavos).toBe(0);
  });
  it("line totals round half-up; numbering", () => {
    expect(lineTotal(2.5, 1_101)).toBe(2_753); // 2752.5 → 2753
    expect(quotationNumber("2026-12-01", 3)).toBe("QTN-20261201-0003");
    expect(quotationNumber("2026-12-01", 3, 1)).toBe("QTN-20261201-0003-R1");
  });
  it("discount approval above 10%", () => {
    expect(discountNeedsApproval(c(1_000), c(10_000))).toBe(false);
    expect(discountNeedsApproval(c(1_001), c(10_000))).toBe(true);
    expect(discountNeedsApproval(0, c(10_000))).toBe(false);
    expect(discountNeedsApproval(c(1_500), c(10_000), 2000)).toBe(false);
  });
});

describe("stock", () => {
  it("never negative without an override", () => {
    expect(() => assertCanIssue(5, 6)).toThrow(StockError);
    expect(() => assertCanIssue(5, 5)).not.toThrow();
    expect(() => assertCanIssue(5, 6, true)).not.toThrow();
    expect(() => assertCanIssue(5, 0)).toThrow(/above zero/);
    expect(() => assertCanIssue(0.3, 0.1 + 0.2)).not.toThrow(); // float noise
  });
  it("FIFO takes the oldest layers first", () => {
    const r = fifoConsume(
      [
        { id: "a", qtyRemaining: 4, unitCostCentavos: c(500) },
        { id: "b", qtyRemaining: 10, unitCostCentavos: c(600) },
      ],
      6,
    );
    expect(r.draws).toEqual([
      { id: "a", qty: 4 },
      { id: "b", qty: 2 },
    ]);
    expect(r.costCentavos).toBe(c(4 * 500 + 2 * 600));
    expect(r.uncovered).toBe(0);
  });
  it("FIFO beyond the layers values the rest at standard cost", () => {
    const r = fifoConsume([{ id: "a", qtyRemaining: 1, unitCostCentavos: c(100) }], 3, c(120));
    expect(r.costCentavos).toBe(c(100 + 2 * 120));
    expect(r.uncovered).toBe(2);
  });
  it("low stock, count variance and adjustment approval", () => {
    expect(isLowStock(5, 5)).toBe(true);
    expect(isLowStock(6, 5)).toBe(false);
    expect(isLowStock(0, 0)).toBe(false);
    expect(countVariance(10, 8.5)).toBe(-1.5);
    expect(adjustmentNeedsApproval(10, c(400))).toBe(false); // 4,000
    expect(adjustmentNeedsApproval(-20, c(400))).toBe(true); // 8,000
  });
});

describe("production", () => {
  it("scales the BOM to the planned quantity", () => {
    expect(scaleBom([{ stockItemId: "resin", qty: 40 }, { stockItemId: "tio2", qty: 12.5 }], 100, 250)).toEqual([
      { stockItemId: "resin", qty: 100 },
      { stockItemId: "tio2", qty: 31.25 },
    ]);
    expect(() => scaleBom([], 0, 10)).toThrow();
  });
  it("suggested batch quantity and numbering", () => {
    expect(suggestedQty(120, 40, 50)).toBe(30);
    expect(suggestedQty(10, 40, 0)).toBe(0);
    expect(batchNumber("2026-12-01", 4)).toBe("B-20261201-04");
  });
});

describe("jobs", () => {
  it("job costing totals and margin", () => {
    const r = jobCosting({ materialsCentavos: c(20_000), labor: [{ hours: 40, hourlyRateCentavos: c(72.5) }, { hours: 8.5, hourlyRateCentavos: c(87.5) }], otherCentavos: c(3_000), contractCentavos: c(40_000) });
    expect(r.laborCentavos).toBe(c(2_900) + c(743.75));
    expect(r.totalCostCentavos).toBe(c(20_000 + 2_900 + 743.75 + 3_000));
    expect(r.marginCentavos).toBe(c(40_000) - r.totalCostCentavos);
    expect(r.marginBps).toBe(Math.round((r.marginCentavos! * 10_000) / c(40_000)));
    expect(jobCosting({ materialsCentavos: 0, labor: [], otherCentavos: 0, contractCentavos: null }).marginCentavos).toBeNull();
  });
  it("warranty end dates", () => {
    expect(warrantyEnd("2026-12-01", 5)).toBe("2031-12-01");
    expect(warrantyEnd("2028-02-29", 1)).toBe("2029-02-28");
  });
  it("crew conflicts: leave and double-booking", () => {
    const w = crewConflicts({ start: "2026-12-07", end: "2026-12-10" }, [
      { employeeId: "1", name: "Romeo", leaves: [{ start: "2026-12-09", end: "2026-12-09" }], jobs: [] },
      { employeeId: "2", name: "Ruben", leaves: [], jobs: [{ number: "JO-2026-0004", start: "2026-12-10", end: "2026-12-12" }] },
      { employeeId: "3", name: "Jeffrey", leaves: [{ start: "2026-12-11", end: "2026-12-12" }], jobs: [] },
    ]);
    expect(w).toEqual(["Romeo is on approved leave during this job.", "Ruben is already on JO-2026-0004 on overlapping days."]);
  });
  it("progress from sqm per coat", () => {
    expect(progressFromSqm([{ coat: 1, sqm: 120 }, { coat: 2, sqm: 60 }], 120, 2)).toBe(75);
    expect(progressFromSqm([{ coat: 1, sqm: 500 }], 120, 2)).toBe(50);
  });
});
