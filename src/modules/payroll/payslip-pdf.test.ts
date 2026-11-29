/** Stage 7C: print geometry, cash breakdown and the PDF itself (fictional people). */
import { describe, expect, it } from "vitest";

import { DEFAULT_LAYOUT, MM, cashBreakdown, slipFileName, slotsFor } from "./payslip-layout";
import { renderPayslip, renderPrintPack, renderReleaseSheet, type PayslipView } from "./payslip-pdf";

const toMm = (pt: number) => pt / MM;
/** Every page's MediaBox [w, h] in points. */
const boxes = (pdf: Buffer) => [...pdf.toString("latin1").matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])]);

describe("print geometry", () => {
  const g = slotsFor(DEFAULT_LAYOUT);
  it("A4 portrait, 3 slots of 99 mm with cut lines at 99 and 198 mm", () => {
    expect(g.page).toEqual({ width: 595.28, height: 841.89 });
    expect(toMm(g.slotHeight)).toBeCloseTo(99, 0);
    expect(g.cutLines.map(toMm).map(Math.round)).toEqual([99, 198]);
  });
  it("each slip is 176 × 81 mm within 0.5 mm, centred in its third", () => {
    for (const [i, sl] of g.slips.entries()) {
      expect(Math.abs(toMm(sl.width) - 176)).toBeLessThan(0.5);
      expect(Math.abs(toMm(sl.height) - 81)).toBeLessThan(0.5);
      expect(Math.abs(toMm(sl.left) - 17)).toBeLessThan(0.5);
      expect(Math.abs(toMm(sl.top - i * g.slotHeight) - 9)).toBeLessThan(0.5);
    }
  });
  it("2-up and 1-up layouts", () => {
    expect(slotsFor({ ...DEFAULT_LAYOUT, perPage: 2 }).slips).toHaveLength(2);
    expect(slotsFor({ ...DEFAULT_LAYOUT, perPage: 1 }).cutLines).toHaveLength(0);
  });
});

describe("cash breakdown", () => {
  it.each([
    [718_000, { 100000: 7, 50000: 0, 20000: 0, 10000: 1, 5000: 1, 2000: 1 }, 1_000],
    [1_234_567, { 100000: 12, 50000: 0, 20000: 1, 10000: 1, 5000: 0, 2000: 2 }, 567],
    [0, { 100000: 0, 50000: 0, 20000: 0, 10000: 0, 5000: 0, 2000: 0 }, 0],
    [-500, { 100000: 0, 50000: 0, 20000: 0, 10000: 0, 5000: 0, 2000: 0 }, 0],
  ])("%s centavos", (net, bills, coins) => {
    const r = cashBreakdown(net);
    expect(r.bills).toEqual(bills);
    expect(r.coins).toBe(coins);
    const sum = Object.entries(r.bills).reduce((s, [d, n]) => s + Number(d) * n, 0) + r.coins;
    expect(sum).toBe(Math.max(0, net));
  });
});

it("file names: 2026-06-A_CPPMI-0001_SANTOS-Mario.pdf", () => {
  expect(slipFileName("2026-06-A", 1, "Santos", "Mario Jose")).toBe("2026-06-A_CPPMI-0001_SANTOS-Mario.pdf");
  expect(slipFileName("2026-06-B", 12, "Basquiñas", "Juan")).toBe("2026-06-B_CPPMI-0012_BASQUINAS-Juan.pdf");
});

const slip = (over: Partial<PayslipView> = {}): PayslipView => ({
  periodCode: "2026-06-A",
  periodLabel: "A",
  periodStart: new Date("2026-05-26T00:00:00Z"),
  periodEnd: new Date("2026-06-10T00:00:00Z"),
  half: "A",
  payDate: new Date("2026-06-15T00:00:00Z"),
  seq: 1,
  employeeNo: "000001",
  lastName: "Santos",
  firstName: "Mario",
  name: "Santos, Mario",
  position: "Applicator",
  department: "Operations",
  payMethod: "CASH",
  mode: "COMPLIANT",
  lines: [
    { code: "BASIC", label: "Basic salary", kind: "EARNING", amount: 704_000, note: "88 h x 80.00" },
    { code: "OT", label: "Overtime", kind: "EARNING", amount: 40_000, note: "4 h x 125%" },
    ...Array.from({ length: 9 }, (_, i) => ({ code: `D${i}`, label: `Deduction ${i + 1}`, kind: "DEDUCTION" as const, amount: 1_000 * (i + 1) })),
  ],
  gross: 744_000,
  deductions: 45_000,
  net: 699_000,
  cashAdvanceBalance: 150_000,
  ...over,
});

describe("PDFs", () => {
  it("print pack: A4 pages (595.28 × 841.89 pt), 3 slips per page, long names and 9 deductions", async () => {
    const long = "Dela Cruz-Villanueva, Maria Josefina Luz"; // 40 characters
    const pdf = await renderPrintPack([slip(), slip({ name: long }), slip(), slip({ draft: true })]);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    const pages = boxes(pdf);
    expect(pages).toHaveLength(2); // 4 slips, 3 per page
    for (const [w, h] of pages) {
      expect(w).toBeCloseTo(595.28, 1);
      expect(h).toBeCloseTo(841.89, 1);
    }
  }, 30_000);
  it("single slip page is the slip size; release sheet renders", async () => {
    const [[w, h]] = boxes(await renderPayslip(slip())) as [[number, number]];
    expect(Math.abs(toMm(w) - 176)).toBeLessThan(0.5);
    expect(Math.abs(toMm(h) - 81)).toBeLessThan(0.5);
    expect((await renderReleaseSheet([slip(), slip()], "2026-06-A")).subarray(0, 4).toString()).toBe("%PDF");
  }, 30_000);
});
