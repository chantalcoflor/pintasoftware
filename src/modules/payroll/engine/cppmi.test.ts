/** CPPMI semi-monthly engine. Fictional people and numbers only (real data: golden.test.ts). */
import { describe, expect, it } from "vitest";

import { PAGIBIG_2026, PHILHEALTH_2026, PREMIUMS, TAX_MONTHLY, TAX_SEMI_MONTHLY, sss2025Brackets } from "../../../../prisma/seed/rates";

import { COMPLIANT, LEGACY, computeCutoff, computeMonth, type PayProfileInput, type RateTables } from "./cppmi";

const c = (pesos: number) => Math.round(pesos * 100);
const T: RateTables = {
  sss: sss2025Brackets(),
  philhealth: PHILHEALTH_2026,
  pagibig: PAGIBIG_2026,
  taxSemiMonthly: TAX_SEMI_MONTHLY,
  taxMonthly: TAX_MONTHLY,
  otMultiplierBps: Object.fromEntries(PREMIUMS.map((p) => [p.dayType, p.overtime])),
};

const hourly: PayProfileInput = {
  payBasis: "HOURLY",
  hourlyRate: 80,
  semiMonthlyBasic: null,
  paidCutoff: "BOTH",
  allowance: { mode: "PER_HOUR", amount: c(5) },
  load: c(150),
  transpo: 0,
};
const noDed = { water: 0, cashAdvance: 0, cashAdvanceBalance: null, sssLoan: 0, pagibigLoan: 0 };
const att = (hours: number, extra: Partial<{ otHours: number; holidayHours: number; leaveHours: number }> = {}) => ({
  hours,
  otHours: 0,
  holidayHours: 0,
  leaveHours: 0,
  ...extra,
});

describe("earnings (steps 1–7)", () => {
  it("hourly basic, per-hour allowance, OT 125%, leave, load, holiday", () => {
    const r = computeCutoff(
      { half: "A", profile: hourly, attendance: att(88, { otHours: 4, holidayHours: 8, leaveHours: 8 }), deductions: { ...noDed, pagibigFlat: c(200) } },
      T,
      LEGACY,
    );
    expect(r.basic).toBe(c(7_040));
    expect(r.allowance).toBe(c(440));
    expect(r.overtime).toBe(c(400));
    expect(r.leavePay).toBe(c(640));
    expect(r.holiday).toBe(c(640));
    expect(r.load).toBe(c(150));
    expect(r.gross).toBe(c(7_040 + 440 + 400 + 640 + 640 + 150));
    expect(r.totalBasic).toBe(c(7_040 + 640 + 640)); // never OT or allowance
  });

  it("sub-centavo hourly rates round once per line, half-up", () => {
    const p = { ...hourly, hourlyRate: 109.195, allowance: { mode: "NONE" as const, amount: 0 }, load: 0 };
    const r = computeCutoff({ half: "A", profile: p, attendance: att(3), deductions: noDed }, T, LEGACY);
    expect(r.basic).toBe(32_759); // 327.585 → 327.59
  });

  it("monthly staff: half the monthly basic; B-only officers get nothing in A", () => {
    const m: PayProfileInput = { ...hourly, payBasis: "MONTHLY", hourlyRate: 120, semiMonthlyBasic: c(12_500), allowance: { mode: "FIXED_PER_CUTOFF", amount: c(1_000) } };
    expect(computeCutoff({ half: "A", profile: m, attendance: att(0), deductions: noDed }, T, LEGACY).basic).toBe(c(12_500));
    const officer = { ...m, paidCutoff: "B" as const };
    const a = computeCutoff({ half: "A", profile: officer, attendance: att(0), deductions: noDed }, T, LEGACY);
    expect(a.gross).toBe(0);
    const b = computeCutoff({ half: "B", profile: officer, attendance: att(0), deductions: noDed }, T, LEGACY);
    expect(b.basic + b.allowance + b.load).toBe(c(12_500 + 1_000 + 150));
  });

  it("warns when a monthly person also has holiday hours (possible double pay)", () => {
    const m: PayProfileInput = { ...hourly, payBasis: "MONTHLY", semiMonthlyBasic: c(10_000) };
    const r = computeCutoff({ half: "A", profile: m, attendance: att(0, { holidayHours: 8 }), deductions: noDed }, T, LEGACY);
    expect(r.warnings.join()).toMatch(/paid twice/);
  });

  it("DOLE overtime by day type in COMPLIANT mode", () => {
    const r = computeCutoff(
      { half: "A", profile: hourly, attendance: { ...att(80), otByDayType: { ORDINARY: 2, REST_DAY: 8 } }, deductions: noDed },
      T,
      COMPLIANT,
    );
    expect(r.overtime).toBe(c(2 * 80 * 1.25) + c(8 * 80 * 1.69));
  });

  it("regular holiday worked: 200% in COMPLIANT, 100% in LEGACY", () => {
    const a = { ...att(80), holidayWorkedHours: 8 };
    expect(computeCutoff({ half: "A", profile: hourly, attendance: a, deductions: noDed }, T, COMPLIANT).holiday).toBe(c(1_280));
    expect(computeCutoff({ half: "A", profile: hourly, attendance: a, deductions: noDed }, T, LEGACY).holiday).toBe(c(640));
  });
});

describe("deductions by cut-off", () => {
  it("A: flat Pag-IBIG and typed tax (LEGACY); no SSS or PhilHealth", () => {
    const r = computeCutoff({ half: "A", profile: hourly, attendance: att(88), deductions: { ...noDed, pagibigFlat: c(200), typedTax: c(12.5) } }, T, LEGACY);
    const codes = r.lines.filter((l) => l.kind === "DEDUCTION").map((l) => l.code);
    expect(codes).toContain("PAGIBIG");
    expect(codes).not.toContain("SSS");
    expect(codes).not.toContain("PHILHEALTH");
    expect(r.tax).toBe(c(12.5));
    expect(r.net).toBe(r.gross - c(200) - c(12.5));
  });

  it("B: SSS on A+B gross, legacy PhilHealth on Basic B + Total basic A × 4.5% ÷ 2", () => {
    const { A, B } = computeMonth(
      { profile: hourly, attendance: att(88, { holidayHours: 8 }), deductions: { ...noDed, pagibigFlat: c(200) } },
      { profile: hourly, attendance: att(88, { leaveHours: 8 }), deductions: { ...noDed, water: c(50) } },
      T,
      LEGACY,
    );
    expect(B.monthlyGross).toBe(A.gross + B.gross);
    expect(B.monthlyGross).toBe(c(16_540));
    expect(B.sss!.msc).toBe(c(16_500));
    expect(B.sss!.ee).toBe(c(825));
    // Workbook uses Basic B (no leave) + Total basic A
    const base = c(7_040) + c(7_040 + 640);
    expect(B.philhealth!.base).toBe(base);
    expect(B.philhealth!.ee).toBe(Math.round((base * 450) / 10_000 / 2));
    expect(B.lines.find((l) => l.code === "WATER")!.amount).toBe(c(50));
  });

  it("COMPLIANT PhilHealth uses A+B total basic at 2.5% with the floor", () => {
    const small = { ...hourly, hourlyRate: 50 };
    const { B } = computeMonth(
      { profile: small, attendance: att(40), deductions: noDed },
      { profile: small, attendance: att(40), deductions: noDed },
      T,
      COMPLIANT,
    );
    expect(B.philhealth!.base).toBe(c(10_000)); // 4,000 → floor
    expect(B.philhealth!.ee).toBe(c(250));
  });

  it("no pay → no SSS", () => {
    const { B } = computeMonth(
      { profile: { ...hourly, load: 0, allowance: { mode: "NONE", amount: 0 } }, attendance: att(0), deductions: noDed },
      { profile: { ...hourly, load: 0, allowance: { mode: "NONE", amount: 0 } }, attendance: att(0), deductions: noDed },
      T,
      LEGACY,
    );
    expect(B.sss!.ee).toBe(0);
    expect(B.philhealth!.ee).toBe(0);
  });

  it("cash advance instalment stops at the ledger balance and carries across A → B", () => {
    const { A, B } = computeMonth(
      { profile: hourly, attendance: att(88), deductions: { ...noDed, cashAdvance: c(500), cashAdvanceBalance: c(700) } },
      { profile: hourly, attendance: att(88), deductions: { ...noDed, cashAdvance: c(500) } },
      T,
      LEGACY,
    );
    expect(A.lines.find((l) => l.code === "CASH_ADVANCE")!.amount).toBe(c(500));
    expect(B.lines.find((l) => l.code === "CASH_ADVANCE")!.amount).toBe(c(200));
    expect(B.cashAdvanceBalanceAfter).toBe(0);
  });

  it("negative net: LEGACY shows it, COMPLIANT carries it to the next cut-off", () => {
    const tiny = { ...hourly, load: 0, allowance: { mode: "NONE" as const, amount: 0 } };
    const legacy = computeCutoff({ half: "A", profile: tiny, attendance: att(0), deductions: { ...noDed, pagibigFlat: c(200) } }, T, LEGACY);
    expect(legacy.net).toBe(-c(200));
    const { A, B } = computeMonth(
      { profile: tiny, attendance: att(1), deductions: { ...noDed, sssLoan: c(300) } },
      { profile: tiny, attendance: att(88), deductions: noDed },
      T,
      COMPLIANT,
    );
    expect(A.net).toBe(0);
    expect(A.carryOut).toBeGreaterThan(0);
    expect(B.lines.find((l) => l.code === "CARRY_IN")!.amount).toBe(A.carryOut);
  });

  it("COMPLIANT monthly tax in B subtracts the tax already withheld in A", () => {
    const rich: PayProfileInput = { ...hourly, payBasis: "MONTHLY", hourlyRate: 300, semiMonthlyBasic: c(25_000), allowance: { mode: "NONE", amount: 0 }, load: 0 };
    const opts = { ...COMPLIANT, tax: "MONTHLY_IN_B" as const };
    const { A, B } = computeMonth({ profile: rich, attendance: att(0), deductions: noDed }, { profile: rich, attendance: att(0), deductions: noDed }, T, opts);
    expect(A.tax).toBe(0); // MONTHLY_IN_B: nothing in A
    expect(B.tax).toBeGreaterThan(0);
    expect(B.lines.filter((l) => l.code === "WTAX")).toHaveLength(1);
  });

  it("minimum-wage earners pay no withholding tax", () => {
    const mwe = { ...hourly, hourlyRate: 200, minimumWageEarner: true };
    const r = computeCutoff({ half: "A", profile: mwe, attendance: att(88), deductions: noDed }, T, COMPLIANT);
    expect(r.tax).toBe(0);
  });

  it("totals are sums of rounded lines", () => {
    const p = { ...hourly, hourlyRate: 91.137 };
    const { A, B } = computeMonth(
      { profile: p, attendance: att(87.5, { otHours: 3.25 }), deductions: { ...noDed, pagibigFlat: c(200) } },
      { profile: p, attendance: att(86, { otHours: 1.5, leaveHours: 8 }), deductions: { ...noDed, water: c(80) } },
      T,
      LEGACY,
    );
    for (const r of [A, B]) {
      const earn = r.lines.filter((l) => l.kind === "EARNING").reduce((s, l) => s + l.amount, 0);
      const ded = r.lines.filter((l) => l.kind === "DEDUCTION").reduce((s, l) => s + l.amount, 0);
      expect(earn).toBe(r.gross);
      expect(ded).toBe(r.deductions);
      expect(r.net).toBe(earn - ded);
      for (const l of r.lines) expect(Number.isInteger(l.amount)).toBe(true);
    }
  });
});
