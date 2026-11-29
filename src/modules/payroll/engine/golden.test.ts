/**
 * Golden test: the engine must reproduce CPPMI's June 2026 workbook to the centavo (LEGACY),
 * and the COMPLIANT PhilHealth figures. Reads the private employee file, which is gitignored
 * (prisma/seed-data/private/). Skips with a message when the file is absent.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { PAGIBIG_2026, PHILHEALTH_2026, PREMIUMS, TAX_MONTHLY, TAX_SEMI_MONTHLY, sss2025Brackets } from "../../../../prisma/seed/rates";

import { COMPLIANT, LEGACY, computeMonth, type Half, type PayProfileInput, type RateTables } from "./cppmi";

const FILE = path.resolve(__dirname, "../../../../prisma/seed-data/private/cppmi-employees.json");
const present = existsSync(FILE);
if (!present) console.warn(`[golden] ${FILE} not found — golden payroll tests skipped (private fixture).`);

/* eslint-disable @typescript-eslint/no-explicit-any */
type Emp = any;
const c = (pesos: number | null | undefined) => Math.round((pesos ?? 0) * 100);
const T: RateTables = {
  sss: sss2025Brackets(),
  philhealth: PHILHEALTH_2026,
  pagibig: PAGIBIG_2026,
  taxSemiMonthly: TAX_SEMI_MONTHLY,
  taxMonthly: TAX_MONTHLY,
  otMultiplierBps: Object.fromEntries(PREMIUMS.map((p) => [p.dayType, p.overtime])),
};

function inputs(e: Emp, half: Half, paidCutoff: "A" | "B" | "BOTH") {
  const key = half === "A" ? "cutoffA" : "cutoffB";
  const att = e.june2026[key];
  const rate = att.rate ?? e.hourlyRate ?? e.hourlyRateForOtLeave ?? 0;
  const allow = e.allowance[key];
  const profile: PayProfileInput = {
    payBasis: e.payBasis,
    hourlyRate: rate,
    semiMonthlyBasic: e.payBasis === "MONTHLY" ? c(e.semiMonthlyBasic) : null,
    paidCutoff,
    allowance: { mode: allow.mode, amount: c(allow.amount) },
    load: c(e.loadAllowance[key]),
    transpo: c(att.transpo),
  };
  const r = e.recurringDeductions;
  return {
    profile,
    attendance: { hours: att.hours, otHours: att.otHours, holidayHours: att.holidayHours, leaveHours: att.slvlHours, rate },
    deductions: {
      pagibigFlat: half === "A" ? c(r.pagibigCutoffA) : 0,
      water: half === "B" ? c(r.waterCutoffB) : 0,
      cashAdvance: c(half === "A" ? e.cashAdvance.deductCutoffA : e.cashAdvance.deductCutoffB),
      cashAdvanceBalance: null,
      sssLoan: c(r.sssLoan[key]),
      pagibigLoan: half === "B" ? c(r.pagibigLoanCutoffB) : 0,
      typedTax: half === "A" ? c(e.withholdingTaxCutoffA_typed) : undefined,
    },
  };
}

const employees: Emp[] = present ? (JSON.parse(readFileSync(FILE, "utf8")).employees as Emp[]).filter((e) => e.computed?.legacy) : [];

function run(e: Emp, opts = LEGACY) {
  const bOnly = e.payBasis === "MONTHLY" && e.computed.legacy.A.basic === 0;
  const paid = bOnly ? "B" : "BOTH";
  return computeMonth(inputs(e, "A", paid), inputs(e, "B", paid), T, opts);
}

describe.skipIf(!present)("golden: June 2026 workbook (private fixture)", () => {
  it("has employees to check", () => expect(employees.length).toBeGreaterThan(15));

  it.each(employees.map((e) => [e.employeeNo ?? e.lastName, e]))("%s — LEGACY reproduces the workbook", (_id, e: Emp) => {
    const { A, B } = run(e);
    const la = e.computed.legacy.A;
    const lb = e.computed.legacy.B;
    expect({ basic: A.basic, allowance: A.allowance, ot: A.overtime, slvl: A.leavePay, load: A.load, holiday: A.holiday, gross: A.gross, net: A.net }).toEqual({
      basic: c(la.basic),
      allowance: c(la.allowance),
      ot: c(la.overtime),
      slvl: c(la.slvl),
      load: c(la.load),
      holiday: c(la.holiday),
      gross: c(la.gross),
      net: c(la.net),
    });
    expect({ gross: B.gross, monthlyGross: B.monthlyGross, msc: B.sss!.msc, sss: B.sss!.ee, philhealth: B.philhealth!.ee, net: B.net }).toEqual({
      gross: c(lb.gross),
      monthlyGross: c(lb.monthlyGross),
      msc: c(lb.msc),
      sss: c(lb.sss),
      philhealth: c(lb.philhealth),
      net: c(lb.net),
    });
  });

  it("cut-off totals match the payroll sheet", () => {
    let netA = 0;
    let netB = 0;
    for (const e of employees) {
      const { A, B } = run(e);
      netA += A.net;
      netB += B.net;
    }
    // Expected totals come from the private file too: no real pay figures in git
    expect(netA).toBe(employees.reduce((x, e) => x + c(e.computed.legacy.A.net), 0));
    expect(netB).toBe(employees.reduce((x, e) => x + c(e.computed.legacy.B.net), 0));
  });

  it.each(employees.filter((e) => e.computed.compliant?.B).map((e) => [e.employeeNo ?? e.lastName, e]))(
    "%s — COMPLIANT PhilHealth (2.5% of A+B basic, floor/ceiling)",
    (_id, e: Emp) => {
      // Only PhilHealth changes in the golden comparison: flat OT, typed tax, flat Pag-IBIG.
      const { B } = run(e, { ...LEGACY, philhealth: COMPLIANT.philhealth });
      expect(B.philhealth!.ee).toBe(c(e.computed.compliant.B.philhealth));
      expect(B.net).toBe(c(e.computed.compliant.B.net));
    },
  );
});
