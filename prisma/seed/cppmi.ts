/**
 * Loads CPPMI's real employees from prisma/seed-data/private/cppmi-employees.json
 * (gitignored; generated from the June 2026 payroll workbook). Never invents people.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PrismaClient } from "../../src/generated/prisma/client";

export const EMPLOYEE_FILE = join(
  import.meta.dirname,
  "..",
  "seed-data",
  "private",
  "cppmi-employees.json",
);

type Mode = "PER_HOUR" | "FIXED_PER_CUTOFF" | "NONE";
interface FileEmployee {
  employeeNo: string | null;
  fullName: string;
  lastName: string;
  firstName: string;
  middleInitial: string;
  department: string;
  position: string;
  payBasis: "HOURLY" | "MONTHLY" | string;
  hourlyRate?: number;
  semiMonthlyBasic?: number;
  hourlyRateForOtLeave?: number | null;
  allowance?: { cutoffA: { mode: Mode; amount: number }; cutoffB: { mode: Mode; amount: number } };
  loadAllowance?: { cutoffA: number; cutoffB: number };
  recurringDeductions?: {
    pagibigCutoffA: number;
    waterCutoffB: number;
    sssLoan: { cutoffA: number; cutoffB: number };
    pagibigLoanCutoffB: number;
  };
  cashAdvance?: {
    deductCutoffA: number;
    deductCutoffB: number;
    balanceAfter2026_06_30: number | null;
  };
  leave: { silDays2026: number | null; birthdayMonth: string | null; leaveDates2026: string[] };
  june2026?: { cutoffA: { rate: number | null }; cutoffB: { rate: number | null } };
  workbook?: { cutoffA: { gross: number }; cutoffB: { gross: number } };
  note?: string;
}
export interface EmployeeFile {
  employees: FileEmployee[];
}

export function readEmployeeFile(): EmployeeFile {
  if (!existsSync(EMPLOYEE_FILE)) {
    throw new Error(
      `Missing ${EMPLOYEE_FILE}.\nPinta only seeds CPPMI's real employees. Copy cppmi-employees.json there (it is gitignored) and run the seed again.`,
    );
  }
  const data = JSON.parse(readFileSync(EMPLOYEE_FILE, "utf8")) as EmployeeFile;
  if (!Array.isArray(data.employees) || data.employees.length === 0)
    throw new Error("cppmi-employees.json has no employees.");
  return data;
}

const CONFIRM = /\s*\[CONFIRM\]\s*/g;
export const clean = (s: string) => s.replace(CONFIRM, " ").trim();
const needsConfirm = (e: FileEmployee) =>
  JSON.stringify([e.department, e.position, e.payBasis]).includes("[CONFIRM]") || !e.employeeNo;
const peso = (n: number) => Math.round(n * 100);
const date = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** Department codes for the department names in the file (plus IT, which CPPMI will staff later). */
export const DEPARTMENT_CODES: Record<string, string> = {
  Admin: "ADMIN",
  Operations: "OPERATIONS",
  Production: "PRODUCTION",
  "R&D": "RND",
  Maintenance: "MAINTENANCE",
  Logistics: "LOGISTICS",
  Security: "SECURITY",
  Officers: "OFFICERS",
  IT: "IT",
};

/** Group sorted dates into runs of consecutive calendar days. */
export function consecutiveRuns(
  dates: string[],
): Array<{ start: string; end: string; days: number }> {
  const sorted = [...new Set(dates)].sort();
  const runs: Array<{ start: string; end: string; days: number }> = [];
  for (const d of sorted) {
    const last = runs.at(-1);
    if (last && Date.parse(d) - Date.parse(last.end) === 86_400_000) {
      last.end = d;
      last.days++;
    } else runs.push({ start: d, end: d, days: 1 });
  }
  return runs;
}

/** Allowance rows: one BOTH row when A and B match, otherwise one row per cut-off. */
function allowanceRows(a: FileEmployee["allowance"], code: string, from: Date) {
  if (!a) return [];
  const rows: Array<{
    componentCode: string;
    mode: "PER_HOUR" | "FIXED_PER_CUTOFF";
    amountCentavos: number;
    cutoff: "A" | "B" | "BOTH";
    effectiveFrom: Date;
  }> = [];
  const same = a.cutoffA.mode === a.cutoffB.mode && a.cutoffA.amount === a.cutoffB.amount;
  const push = (x: { mode: Mode; amount: number }, cutoff: "A" | "B" | "BOTH") => {
    if (x.mode === "NONE" || !x.amount) return;
    rows.push({
      componentCode: code,
      mode: x.mode,
      amountCentavos: peso(x.amount),
      cutoff,
      effectiveFrom: from,
    });
  };
  if (same) push(a.cutoffA, "BOTH");
  else {
    push(a.cutoffA, "A");
    push(a.cutoffB, "B");
  }
  return rows;
}

export interface SeededEmployees {
  byNo: Map<string, string>;
  total: number;
  onHold: number;
}

export async function seedCppmiEmployees(
  db: PrismaClient,
  scheduleId: string,
): Promise<SeededEmployees> {
  const { employees } = readEmployeeFile();
  const depts = new Map((await db.department.findMany()).map((d) => [d.name, d.id]));
  const [sil, bday] = await Promise.all([
    db.leaveType.findUniqueOrThrow({ where: { code: "SIL" } }),
    db.leaveType.findUniqueOrThrow({ where: { code: "BDAY" } }),
  ]);
  const byNo = new Map<string, string>();
  let onHold = 0;
  let pending = 0;

  for (const e of employees) {
    const deptName = clean(e.department);
    const departmentId = depts.get(deptName);
    if (!departmentId) throw new Error(`Department “${deptName}” for ${e.fullName} isn't seeded.`);
    const title = clean(e.position);
    const position = await db.position.upsert({
      where: { departmentId_title: { departmentId, title } },
      create: {
        departmentId,
        title,
        isManagerial: /head|supervisor|president|treasurer|vice|sec/i.test(title),
      },
      update: {},
    });
    const confirm = needsConfirm(e);
    if (confirm) onHold++;
    const employeeNo = e.employeeNo ?? `PENDING-${String(++pending).padStart(3, "0")}`;
    const year = e.employeeNo ? Number(e.employeeNo.slice(0, 4)) : 2026;
    const monthly = e.payBasis === "MONTHLY";
    const hourly = e.payBasis === "HOURLY";
    const paidInBOnly =
      monthly && e.workbook?.cutoffA.gross === 0 && (e.workbook?.cutoffB.gross ?? 0) > 0;
    const monthlyCentavos =
      monthly && e.semiMonthlyBasic
        ? peso(paidInBOnly ? e.semiMonthlyBasic : e.semiMonthlyBasic * 2)
        : null;
    const hourlyCentavos = hourly && e.hourlyRate ? peso(e.hourlyRate) : null;
    const exactRate = hourly ? e.hourlyRate : (e.hourlyRateForOtLeave ?? undefined);
    const birthMonth = e.leave.birthdayMonth
      ? MONTHS.indexOf(e.leave.birthdayMonth.toLowerCase()) + 1 || null
      : null;
    const field = /applicator|leadman/i.test(title);
    const from = date(`${year}-01-01`);

    const emp = await db.employee.create({
      data: {
        employeeNo,
        lastName: e.lastName,
        firstName: e.firstName,
        middleName: e.middleInitial || null,
        departmentId,
        positionId: position.id,
        scheduleId,
        status: confirm ? "ON_HOLD" : "REGULAR",
        dateHired: from,
        dateHiredEstimated: true,
        regularizationDate: confirm ? null : from,
        payBasis: monthly ? "MONTHLY" : "HOURLY",
        basicMonthlyCentavos: monthlyCentavos,
        hourlyRateCentavos: hourlyCentavos,
        isApplicatorField: field,
        birthMonth,
        notes: e.note ? `[CONFIRM] ${e.note}` : null,
        allowances: {
          create: [
            ...allowanceRows(e.allowance, "ALLOWANCE", from),
            ...(e.loadAllowance
              ? allowanceRows(
                  {
                    cutoffA: {
                      mode: e.loadAllowance.cutoffA ? "FIXED_PER_CUTOFF" : "NONE",
                      amount: e.loadAllowance.cutoffA,
                    },
                    cutoffB: {
                      mode: e.loadAllowance.cutoffB ? "FIXED_PER_CUTOFF" : "NONE",
                      amount: e.loadAllowance.cutoffB,
                    },
                  },
                  "LOAD",
                  from,
                )
              : []),
          ],
        },
        ...(monthly || hourly
          ? {
              payProfile: {
                create: {
                  payBasis: monthly ? "MONTHLY" : "HOURLY",
                  monthlySalaryCentavos: monthlyCentavos,
                  hourlyRateCentavos: hourlyCentavos,
                  hourlyRateExact: exactRate ?? null,
                  paidCutoff: paidInBOnly ? "B" : "BOTH",
                  isOfficer: deptName === "Officers",
                  payMethod: "CASH",
                  rateNote:
                    e.june2026 &&
                    e.june2026.cutoffA.rate !== null &&
                    e.june2026.cutoffB.rate !== null &&
                    e.june2026.cutoffA.rate !== e.june2026.cutoffB.rate
                      ? `[CONFIRM] Rate changed mid-June 2026: ${e.june2026.cutoffA.rate}/h in cut-off A, ${e.june2026.cutoffB.rate}/h in cut-off B.`
                      : null,
                },
              },
            }
          : {}),
      },
    });
    byNo.set(employeeNo, emp.id);

    // Recurring deductions
    const r = e.recurringDeductions;
    if (r) {
      const rows: Array<{
        componentCode: string;
        label: string;
        amountPerCutoffCentavos: number;
        cutoff: "A" | "B" | "BOTH";
        priority: number;
      }> = [];
      if (r.pagibigCutoffA)
        rows.push({
          componentCode: "PAGIBIG",
          label: "Pag-IBIG (HDMF)",
          amountPerCutoffCentavos: peso(r.pagibigCutoffA),
          cutoff: "A",
          priority: 0,
        });
      if (r.waterCutoffB)
        rows.push({
          componentCode: "WATER",
          label: "Water",
          amountPerCutoffCentavos: peso(r.waterCutoffB),
          cutoff: "B",
          priority: 8,
        });
      if (r.sssLoan.cutoffA && r.sssLoan.cutoffA === r.sssLoan.cutoffB) {
        rows.push({
          componentCode: "SSS_LOAN",
          label: "SSS loan",
          amountPerCutoffCentavos: peso(r.sssLoan.cutoffA),
          cutoff: "BOTH",
          priority: 1,
        });
      } else {
        if (r.sssLoan.cutoffA)
          rows.push({
            componentCode: "SSS_LOAN",
            label: "SSS loan",
            amountPerCutoffCentavos: peso(r.sssLoan.cutoffA),
            cutoff: "A",
            priority: 1,
          });
        if (r.sssLoan.cutoffB)
          rows.push({
            componentCode: "SSS_LOAN",
            label: "SSS loan",
            amountPerCutoffCentavos: peso(r.sssLoan.cutoffB),
            cutoff: "B",
            priority: 1,
          });
      }
      if (r.pagibigLoanCutoffB)
        rows.push({
          componentCode: "PAGIBIG_LOAN",
          label: "Pag-IBIG loan",
          amountPerCutoffCentavos: peso(r.pagibigLoanCutoffB),
          cutoff: "B",
          priority: 2,
        });
      if (rows.length)
        await db.recurringDeduction.createMany({
          data: rows.map((x) => ({ ...x, employeeId: emp.id })),
        });
    }

    // Cash-advance ledger: opening balance at 30 June 2026
    const ca = e.cashAdvance;
    if (ca?.balanceAfter2026_06_30 && ca.balanceAfter2026_06_30 > 0) {
      await db.loanLedgerEntry.create({
        data: {
          employeeId: emp.id,
          type: "CASH_ADVANCE",
          kind: "OPENING",
          date: date("2026-06-30"),
          amountCentavos: peso(ca.balanceAfter2026_06_30),
          instalmentCentavos: peso(ca.deductCutoffB || ca.deductCutoffA || 0) || null,
          note: "Opening balance from the Salary Loan sheet (after the Jun 30, 2026 pay)",
        },
      });
    }

    // 2026 leave: SIL balance + the dates already taken as approved requests
    const runs = consecutiveRuns(e.leave.leaveDates2026);
    const used = runs.reduce((s, x) => s + x.days, 0);
    if (e.leave.silDays2026 !== null) {
      await db.leaveBalance.create({
        data: {
          employeeId: emp.id,
          leaveTypeId: sil.id,
          year: 2026,
          entitled: e.leave.silDays2026,
          used,
        },
      });
    }
    if (birthMonth) {
      await db.leaveBalance.create({
        data: { employeeId: emp.id, leaveTypeId: bday.id, year: 2026, entitled: 1 },
      });
    }
    for (const run of runs) {
      await db.leaveRequest.create({
        data: {
          employeeId: emp.id,
          leaveTypeId: sil.id,
          startDate: date(run.start),
          endDate: date(run.end),
          days: run.days,
          status: "APPROVED",
          imported: true,
          reason: "Imported from the 2026 leave sheet",
          decidedAt: date(run.end),
        },
      });
    }

    // ADMIN tasks for anything that needs CPPMI to confirm
    const tasks: string[] = [];
    if (!e.employeeNo)
      tasks.push(
        `Enter the employee number for ${e.fullName.replace(/\.$/, "")} (placeholder ${employeeNo}).`,
      );
    if (JSON.stringify([e.department, e.position, e.payBasis]).includes("[CONFIRM]")) {
      tasks.push(
        `Confirm department, position and pay for ${e.fullName.replace(/\.$/, "")}. ${e.note ?? ""}`.trim(),
      );
    }
    for (const title2 of tasks) {
      await db.activity.create({
        data: {
          type: "TASK",
          entity: "Employee",
          entityId: emp.id,
          title: title2,
          roleKey: "ADMIN",
        },
      });
    }
  }

  await db.activity.create({
    data: {
      type: "TASK",
      entity: "Employee",
      entityId: "all",
      roleKey: "ADMIN",
      title: `Enter real hire dates for all ${employees.length} employees`,
      body: "Hire dates are estimated as January 1 of the year in each employee number. Correct them on each profile (they drive probation, SIL eligibility and tenure).",
    },
  });

  return { byNo, total: employees.length, onHold };
}
