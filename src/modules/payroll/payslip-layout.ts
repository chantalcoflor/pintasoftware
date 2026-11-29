/**
 * Payslip print geometry and cash helpers (Stage 7C). Pure, unit-tested.
 * Measurements come from CPPMI's current Excel slip: 176 × 81 mm, three per A4 sheet.
 */

export const MM = 72 / 25.4; // points per millimetre
export const mm = (v: number) => Math.round(v * MM * 100) / 100;

export type Paper = "A4" | "LETTER" | "LEGAL";
export const PAPER_PT: Record<Paper, { width: number; height: number }> = {
  A4: { width: 595.28, height: 841.89 },
  LETTER: { width: 612, height: 792 },
  LEGAL: { width: 612, height: 1008 },
};

export interface PackLayout {
  paper: Paper;
  perPage: 1 | 2 | 3;
  slipWidthMm: number;
  slipHeightMm: number;
}

export const DEFAULT_LAYOUT: PackLayout = { paper: "A4", perPage: 3, slipWidthMm: 176, slipHeightMm: 81 };

/** Where each slip sits on a page, in points from the page's top-left. */
export function slotsFor(layout: PackLayout) {
  const page = PAPER_PT[layout.paper];
  const slotH = page.height / layout.perPage;
  const w = mm(layout.slipWidthMm);
  const h = mm(layout.slipHeightMm);
  return {
    page,
    slotHeight: slotH,
    slips: Array.from({ length: layout.perPage }, (_, i) => ({
      left: (page.width - w) / 2,
      top: i * slotH + (slotH - h) / 2,
      width: w,
      height: h,
    })),
    cutLines: Array.from({ length: layout.perPage - 1 }, (_, i) => (i + 1) * slotH),
  };
}

export const DENOMINATIONS = [100_000, 50_000, 20_000, 10_000, 5_000, 2_000] as const; // centavos: 1000 … 20

/** Bills for a cash envelope: largest first; anything under ₱20 (incl. centavos) is "coins". */
export function cashBreakdown(netCentavos: number): { bills: Record<number, number>; coins: number } {
  const bills: Record<number, number> = {};
  let rest = Math.max(0, netCentavos);
  for (const d of DENOMINATIONS) {
    bills[d] = Math.floor(rest / d);
    rest -= bills[d] * d;
  }
  return { bills, coins: rest };
}

/** "2026-06-A_CPPMI-0001_SANTOS-Mario.pdf" */
export function slipFileName(code: string, seq: number, lastName: string, firstName: string) {
  const clean = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  return `${code}_CPPMI-${String(seq).padStart(4, "0")}_${clean(lastName).toUpperCase()}-${clean(firstName.split(" ")[0] ?? firstName)}.pdf`;
}
