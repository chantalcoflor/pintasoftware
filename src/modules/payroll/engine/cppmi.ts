/**
 * CPPMI's semi-monthly payroll (docs/pinta/payroll-method.md), as pure functions.
 * Cut-off A: 26th–10th, paid 15th (Pag-IBIG, withholding tax, cash advance, SSS loan).
 * Cut-off B: 11th–25th, paid 30th (SSS on A+B gross, PhilHealth on A+B basic, water, loans).
 * Money is centavos; rates may be sub-centavo (e.g. 109.195/h) and each line is rounded
 * half-up to the centavo; totals are sums of rounded lines.
 */
import { roundHalfUp } from "@/lib/money";

import {
  pagibigContribution,
  philhealthContribution,
  philhealthLegacy,
  sssContribution,
  withholdingTax,
  type PagibigConfig,
  type PhilhealthConfig,
  type SssBracket,
  type TaxBracket,
} from "./contributions";

export type Half = "A" | "B";

export interface PayProfileInput {
  payBasis: "HOURLY" | "MONTHLY";
  /** Hourly staff: pay rate per hour (pesos). Monthly staff: rate for OT, leave and holiday. */
  hourlyRate: number | null;
  /** Monthly staff: semi-monthly basic in centavos (monthly ÷ 2, or the whole amount if paid in one cut-off). */
  semiMonthlyBasic: number | null;
  /** Cut-offs this person is paid in (officers paid in B only). */
  paidCutoff: "A" | "B" | "BOTH";
  allowance: { mode: "PER_HOUR" | "FIXED_PER_CUTOFF" | "NONE"; amount: number }; // centavos (per hour or per cut-off)
  load: number; // centavos per cut-off
  transpo: number; // centavos this cut-off (attendance column)
  minimumWageEarner?: boolean;
  /** One-off earnings (adjustments) this cut-off */
  otherEarnings?: Array<{ code: string; label: string; amount: number; taxable?: boolean }>;
}

export interface AttendanceInput {
  hours: number; // H
  otHours: number; // OT (ordinary days unless broken down)
  holidayHours: number; // HOL: unworked regular-holiday hours (legacy: incl. hours worked on the holiday)
  holidayWorkedHours?: number; // COMPLIANT: hours worked on a regular holiday (paid 200%)
  leaveHours: number; // LV: paid SL/VL hours
  /** Hours worked 10 PM–6 AM (night differential; COMPLIANT only) */
  nightHours?: number;
  /** Optional OT by DOLE day type: { REST_DAY: 4, REGULAR_HOLIDAY: 2, … } */
  otByDayType?: Partial<Record<string, number>>;
  /** Rate override for this cut-off (mid-month rate change) */
  rate?: number | null;
}

export interface DeductionsInput {
  pagibigFlat?: number; // A: CPPMI deducts a flat 200 (LEGACY) — COMPLIANT computes from the table
  water: number; // B
  cashAdvance: number; // instalment this cut-off
  cashAdvanceBalance: number | null; // ledger balance before this cut-off (instalment capped at it)
  sssLoan: number;
  pagibigLoan: number; // B
  otherDeductions?: Array<{ code: string; label: string; amount: number }>;
  /** LEGACY: the tax CPPMI typed by hand */
  typedTax?: number;
  /** Carry-over from the previous cut-off when net went negative */
  carryIn?: number;
}

export interface RateTables {
  sss: readonly SssBracket[];
  philhealth: PhilhealthConfig;
  pagibig: PagibigConfig;
  taxSemiMonthly: readonly TaxBracket[];
  taxMonthly: readonly TaxBracket[];
  /** DOLE overtime multipliers in bps by day type (e.g. ORDINARY 12500, REST_DAY 16900) */
  otMultiplierBps: Record<string, number>;
  /** Night differential premium in bps of the hourly rate (1000 = +10%) */
  nightDiffBps?: number;
}

export interface EngineOptions {
  philhealth: "LEGACY_4_5" | "COMPLIANT";
  overtime: "FLAT_125" | "DOLE";
  tax: "TYPED" | "PER_CUTOFF" | "MONTHLY_IN_B";
  pagibig: "FLAT" | "TABLE";
  holiday: "LEGACY_100" | "DOLE";
  /** Never let net go below zero: carry the rest to the next cut-off. */
  carryNegative: boolean;
  legacyPhilhealthRateBps: number; // 450 in the June workbook
}

export const LEGACY: EngineOptions = {
  philhealth: "LEGACY_4_5",
  overtime: "FLAT_125",
  tax: "TYPED",
  pagibig: "FLAT",
  holiday: "LEGACY_100",
  carryNegative: false,
  legacyPhilhealthRateBps: 450,
};

export const COMPLIANT: EngineOptions = {
  philhealth: "COMPLIANT",
  overtime: "DOLE",
  tax: "PER_CUTOFF",
  pagibig: "TABLE",
  holiday: "DOLE",
  carryNegative: true,
  legacyPhilhealthRateBps: 450,
};

export interface Line {
  code: string;
  label: string;
  kind: "EARNING" | "DEDUCTION" | "EMPLOYER";
  amount: number;
  note?: string;
}

export interface CutoffResult {
  half: Half;
  lines: Line[];
  basic: number;
  allowance: number;
  overtime: number;
  leavePay: number;
  load: number;
  holiday: number;
  transpo: number;
  otherEarnings: number;
  totalBasic: number;
  gross: number;
  taxable: number;
  deductions: number;
  net: number;
  carryOut: number;
  /** B only */
  monthlyGross?: number;
  sss?: { msc: number; ee: number; er: number; ec: number };
  philhealth?: { base: number; ee: number; er: number };
  pagibig?: { ee: number; er: number };
  tax: number;
  cashAdvanceBalanceAfter: number | null;
  warnings: string[];
}

const fmtH = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(2)} h`;
const fmtRate = (r: number) => r.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
/** hours × rate (pesos) × factor → centavos, rounded once. */
const pay = (hours: number, ratePesos: number, factor = 1) => roundHalfUp(hours * ratePesos * factor * 100);

/** Earnings for one cut-off (steps 1–7). */
export function computeEarnings(half: Half, p: PayProfileInput, a: AttendanceInput, t: RateTables, o: EngineOptions) {
  const rate = a.rate ?? p.hourlyRate ?? 0;
  const paidThisCutoff = p.paidCutoff === "BOTH" || p.paidCutoff === half;
  const lines: Line[] = [];
  const warnings: string[] = [];

  // 1. Basic
  let basic = 0;
  if (p.payBasis === "HOURLY") {
    basic = pay(a.hours, rate);
    lines.push({ code: "BASIC", label: "Basic salary", kind: "EARNING", amount: basic, note: `${fmtH(a.hours)} × ${fmtRate(rate)}` });
  } else {
    basic = paidThisCutoff ? (p.semiMonthlyBasic ?? 0) : 0;
    lines.push({ code: "BASIC", label: "Basic salary", kind: "EARNING", amount: basic, note: basic ? "½ of monthly" : undefined });
  }
  // 2. Allowance
  const allowance = p.allowance.mode === "PER_HOUR" ? roundHalfUp(a.hours * p.allowance.amount) : p.allowance.mode === "FIXED_PER_CUTOFF" && paidThisCutoff ? p.allowance.amount : 0;
  lines.push({ code: "ALLOWANCE", label: "Allowance", kind: "EARNING", amount: allowance, note: p.allowance.mode === "PER_HOUR" && allowance ? `${fmtH(a.hours)} × ${(p.allowance.amount / 100).toFixed(2)}` : undefined });
  // 3. Overtime
  let overtime = 0;
  if (o.overtime === "FLAT_125" || !a.otByDayType) {
    overtime = pay(a.otHours, rate, 1.25);
    if (a.otHours) lines.push({ code: "OT", label: "Overtime", kind: "EARNING", amount: overtime, note: `${fmtH(a.otHours)} × 125%` });
    else lines.push({ code: "OT", label: "Overtime", kind: "EARNING", amount: 0 });
  } else {
    const parts: string[] = [];
    for (const [dayType, hours] of Object.entries(a.otByDayType)) {
      if (!hours) continue;
      const bps = t.otMultiplierBps[dayType];
      if (!bps) {
        warnings.push(`No overtime multiplier for ${dayType}`);
        continue;
      }
      overtime += pay(hours, rate, bps / 10_000);
      parts.push(`${fmtH(hours)} × ${bps / 100}%`);
    }
    lines.push({ code: "OT", label: "Overtime", kind: "EARNING", amount: overtime, note: parts.join(" + ") || undefined });
  }
  // 4. SL/VL
  const leavePay = pay(a.leaveHours, rate);
  lines.push({ code: "SLVL", label: "SL/VL", kind: "EARNING", amount: leavePay, note: a.leaveHours ? fmtH(a.leaveHours) : undefined });
  // 5. Load
  const load = paidThisCutoff ? p.load : 0;
  lines.push({ code: "LOAD", label: "Load allowance", kind: "EARNING", amount: load });
  // 6. Regular holiday
  let holiday = pay(a.holidayHours, rate);
  if (o.holiday === "DOLE" && a.holidayWorkedHours) holiday += pay(a.holidayWorkedHours, rate, 2);
  else if (a.holidayWorkedHours) holiday += pay(a.holidayWorkedHours, rate);
  lines.push({ code: "REG_HOLIDAY", label: "Regular holiday", kind: "EARNING", amount: holiday, note: a.holidayHours ? fmtH(a.holidayHours + (a.holidayWorkedHours ?? 0)) : undefined });
  // Night differential (DOLE: +10% of the hourly rate for 10 PM–6 AM); the workbook has none
  let nightDiff = 0;
  if (a.nightHours) {
    if (o.holiday === "DOLE" && t.nightDiffBps) {
      nightDiff = pay(a.nightHours, rate, t.nightDiffBps / 10_000);
      lines.push({ code: "NIGHT_DIFF", label: "Night differential", kind: "EARNING", amount: nightDiff, note: `${fmtH(a.nightHours)} × ${t.nightDiffBps / 100}%` });
    } else warnings.push("Night hours aren't paid a premium in legacy mode.");
  }
  // Transpo (attendance column, now its own line)
  const transpo = p.transpo;
  if (transpo) lines.push({ code: "TRANSPO", label: "Transpo", kind: "EARNING", amount: transpo });
  let other = 0;
  for (const x of p.otherEarnings ?? []) {
    lines.push({ code: x.code, label: x.label, kind: "EARNING", amount: x.amount });
    other += x.amount;
  }
  // 7. Gross and total basic (PhilHealth base: never OT or allowance)
  const gross = basic + allowance + overtime + leavePay + load + holiday + transpo + other + nightDiff;
  const totalBasic = basic + leavePay + holiday;
  if (p.payBasis === "MONTHLY" && (a.holidayHours || a.leaveHours) && basic) {
    warnings.push("Monthly-paid employee has holiday or leave hours on top of the half-month basic: check this isn't paid twice.");
  }
  return { lines, basic, allowance, overtime, leavePay, load, holiday, transpo, other, gross, totalBasic, warnings, rate };
}

export interface CutoffInput {
  half: Half;
  profile: PayProfileInput;
  attendance: AttendanceInput;
  deductions: DeductionsInput;
  /** B needs A's results for SSS (A+B gross) and PhilHealth (A+B basic) */
  cutoffA?: Pick<CutoffResult, "gross" | "basic" | "totalBasic" | "tax" | "taxable">;
}

/** One employee, one cut-off (steps 1–12). */
export function computeCutoff(input: CutoffInput, t: RateTables, o: EngineOptions): CutoffResult {
  const { half, profile: p, attendance: a, deductions: d } = input;
  const e = computeEarnings(half, p, a, t, o);
  const lines = [...e.lines];
  const warnings = [...e.warnings];
  let deductions = 0;
  const add = (code: string, label: string, amount: number, note?: string) => {
    lines.push({ code, label, kind: "DEDUCTION", amount, note });
    deductions += amount;
  };
  let tax = 0;
  let taxable = e.gross;
  let sss: CutoffResult["sss"];
  let philhealth: CutoffResult["philhealth"];
  let pagibig: CutoffResult["pagibig"];
  let monthlyGross: number | undefined;

  if (half === "A") {
    // 8. Pag-IBIG (A), tax, cash advance, SSS loan
    if (o.pagibig === "FLAT") {
      pagibig = { ee: d.pagibigFlat ?? 0, er: d.pagibigFlat ?? 0 };
    } else {
      // Table on an estimated month (this cut-off × 2), still deducted in A per CPPMI practice.
      pagibig = e.gross > 0 || (d.pagibigFlat ?? 0) > 0 ? pagibigContribution(Math.max(e.gross * 2, 1), t.pagibig) : { ee: 0, er: 0 };
    }
    add("PAGIBIG", "Pag-IBIG (HDMF)", pagibig.ee);
    taxable = Math.max(0, e.gross - pagibig.ee);
    if (o.tax === "TYPED") tax = d.typedTax ?? 0;
    else if (o.tax === "PER_CUTOFF" && !p.minimumWageEarner) tax = withholdingTax(taxable, t.taxSemiMonthly);
    if (o.tax !== "TYPED" && d.typedTax !== undefined && d.typedTax !== tax) {
      warnings.push(`Computed tax ${(tax / 100).toFixed(2)} differs from last month's typed ${(d.typedTax / 100).toFixed(2)}.`);
    }
    add("WTAX", "Withholding tax", tax);
  } else {
    // 9. SSS on A+B gross, PhilHealth on A+B basic
    const A = input.cutoffA ?? { gross: 0, basic: 0, totalBasic: 0, tax: 0, taxable: 0 };
    monthlyGross = A.gross + e.gross;
    sss = sssContribution(monthlyGross, t.sss);
    if (o.philhealth === "LEGACY_4_5") {
      // Workbook: (Basic B + Total basic A) × 4.5% ÷ 2
      const base = e.basic + A.totalBasic;
      philhealth = { base, ee: philhealthLegacy(base, o.legacyPhilhealthRateBps), er: philhealthLegacy(base, o.legacyPhilhealthRateBps) };
    } else {
      philhealth = philhealthContribution(A.totalBasic + e.totalBasic, t.philhealth);
    }
    add("WATER", "Water", d.water);
    add("SSS", "SSS", sss.ee, sss.msc ? `MSC ${(sss.msc / 100).toLocaleString("en-PH")}` : undefined);
    add("PHILHEALTH", "PhilHealth", philhealth.ee, philhealth.base ? `${o.philhealth === "COMPLIANT" ? "2.5%" : "2.25%"} of ${(philhealth.base / 100).toLocaleString("en-PH")}` : undefined);
    taxable = Math.max(0, e.gross - sss.ee - philhealth.ee);
    if (o.tax === "PER_CUTOFF" && !p.minimumWageEarner) tax = withholdingTax(taxable, t.taxSemiMonthly);
    if (o.tax === "MONTHLY_IN_B" && !p.minimumWageEarner) {
      const monthTax = withholdingTax(A.taxable + taxable, t.taxMonthly);
      tax = Math.max(0, monthTax - A.tax);
    }
    if (o.tax !== "TYPED") add("WTAX", "Withholding tax", tax);
  }

  // 10. Ledger-backed loans: the instalment stops at the balance
  const caBalance = d.cashAdvanceBalance;
  const ca = caBalance === null ? d.cashAdvance : Math.min(d.cashAdvance, Math.max(0, caBalance));
  add("CASH_ADVANCE", "Cash advance", ca, caBalance !== null && caBalance - ca >= 0 && ca ? `bal. ${((caBalance - ca) / 100).toLocaleString("en-PH", { minimumFractionDigits: 2 })}` : undefined);
  add("SSS_LOAN", "SSS loan", d.sssLoan);
  if (half === "B") add("PAGIBIG_LOAN", "Pag-IBIG loan", d.pagibigLoan);
  for (const x of d.otherDeductions ?? []) add(x.code, x.label, x.amount);
  if (d.carryIn) add("CARRY_IN", "Balance from last cut-off", d.carryIn);

  // 11. Net, with the negative-net guard
  let net = e.gross - deductions;
  let carryOut = 0;
  if (net < 0) {
    if (o.carryNegative) {
      carryOut = -net;
      net = 0;
      warnings.push(`Deductions exceed pay; ${(carryOut / 100).toFixed(2)} carried to the next cut-off.`);
    } else {
      warnings.push("Net pay is negative.");
    }
  }
  // Employer shares (recorded, not deducted)
  if (sss) lines.push({ code: "SSS_ER", label: "SSS (employer)", kind: "EMPLOYER", amount: sss.er + sss.ec });
  if (philhealth) lines.push({ code: "PHILHEALTH_ER", label: "PhilHealth (employer)", kind: "EMPLOYER", amount: philhealth.er });
  if (pagibig) lines.push({ code: "PAGIBIG_ER", label: "Pag-IBIG (employer)", kind: "EMPLOYER", amount: pagibig.er });

  return {
    half,
    lines,
    basic: e.basic,
    allowance: e.allowance,
    overtime: e.overtime,
    leavePay: e.leavePay,
    load: e.load,
    holiday: e.holiday,
    transpo: e.transpo,
    otherEarnings: e.other,
    totalBasic: e.totalBasic,
    gross: e.gross,
    taxable,
    deductions,
    net,
    carryOut,
    monthlyGross,
    sss,
    philhealth,
    pagibig,
    tax,
    cashAdvanceBalanceAfter: caBalance === null ? null : caBalance - ca,
    warnings,
  };
}

/** Both cut-offs of a month for one employee. */
export function computeMonth(
  a: Omit<CutoffInput, "half" | "cutoffA">,
  b: Omit<CutoffInput, "half" | "cutoffA">,
  t: RateTables,
  o: EngineOptions,
) {
  const A = computeCutoff({ ...a, half: "A" }, t, o);
  const B = computeCutoff(
    {
      ...b,
      half: "B",
      cutoffA: A,
      deductions: {
        ...b.deductions,
        cashAdvanceBalance: b.deductions.cashAdvanceBalance ?? A.cashAdvanceBalanceAfter,
        carryIn: (b.deductions.carryIn ?? 0) + A.carryOut,
      },
    },
    t,
    o,
  );
  return { A, B };
}
