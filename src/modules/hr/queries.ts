import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { can, type canViewEmployee } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { decryptOptional, maskValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";

import { isDeemedRegular, tenure } from "./rules";

export type EmployeeTab = "all" | "regular" | "probationary" | "contract" | "separated";

const ACTIVE = ["PROBATIONARY", "REGULAR", "CONTRACTUAL", "PROJECT_BASED", "ON_HOLD"] as const;

export function tabWhere(tab: EmployeeTab): Prisma.EmployeeWhereInput {
  switch (tab) {
    case "regular":
      return { deletedAt: null, status: "REGULAR" };
    case "probationary":
      return { deletedAt: null, status: "PROBATIONARY" };
    case "contract":
      return { deletedAt: null, status: { in: ["CONTRACTUAL", "PROJECT_BASED"] } };
    case "separated":
      return { deletedAt: null, status: { in: ["RESIGNED", "TERMINATED", "RETIRED"] } };
    default:
      return { deletedAt: null, status: { in: [...ACTIVE] } };
  }
}

const ymdOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export async function getTabCounts() {
  const tabs: EmployeeTab[] = ["all", "regular", "probationary", "contract", "separated"];
  const counts = await Promise.all(tabs.map((t) => db.employee.count({ where: tabWhere(t) })));
  return Object.fromEntries(tabs.map((t, i) => [t, counts[i]!])) as Record<EmployeeTab, number>;
}

/** Rows for the employee table. Salary fields only for hr.viewSalary. */
export async function listEmployees(user: SessionUser, tab: EmployeeTab) {
  const today = toManilaYmd();
  const where: Prisma.EmployeeWhereInput = can(user, "hr.view")
    ? tabWhere(tab)
    : { ...tabWhere(tab), isApplicatorField: true };
  const rows = await db.employee.findMany({
    where,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    include: {
      department: { select: { id: true, name: true } },
      position: { select: { id: true, title: true } },
      supervisor: { select: { firstName: true, lastName: true } },
      user: { select: { id: true, isActive: true } },
    },
  });
  const salary = can(user, "hr.viewSalary");
  return rows.map((e) => {
    const hired = ymdOf(e.dateHired)!;
    const probationEnd = ymdOf(e.probationEndDate);
    return {
      id: e.id,
      photoUploadId: e.photoUploadId,
      employeeNo: e.employeeNo,
      name: `${e.lastName}, ${e.firstName}${e.middleName ? ` ${e.middleName.charAt(0)}.` : ""}`,
      position: e.position?.title ?? null,
      positionId: e.positionId,
      department: e.department.name,
      departmentId: e.departmentId,
      status: e.status,
      dateHired: hired,
      hiredEstimated: e.dateHiredEstimated,
      tenure: tenure(hired, ymdOf(e.separationDate) ?? today).label,
      probationEnd,
      deemedRegular: isDeemedRegular(e.status, probationEnd, today),
      supervisor: e.supervisor ? `${e.supervisor.firstName} ${e.supervisor.lastName}` : null,
      field: e.isApplicatorField,
      hasLogin: Boolean(e.user),
      payBasis: salary ? e.payBasis : null,
      rateCentavos: salary
        ? (e.basicMonthlyCentavos ?? e.dailyRateCentavos ?? e.hourlyRateCentavos)
        : null,
    };
  });
}
export type EmployeeRow = Awaited<ReturnType<typeof listEmployees>>[number];

/** Full profile. Government IDs/bank masked unless `reveal` (ADMIN, audited by the caller). */
export async function getEmployeeProfile(id: string, user: SessionUser, reveal = false) {
  const e = await db.employee.findFirst({
    where: { id, deletedAt: null },
    include: {
      department: true,
      position: true,
      supervisor: { select: { id: true, firstName: true, lastName: true } },
      schedule: true,
      user: {
        select: {
          id: true,
          email: true,
          username: true,
          roleKey: true,
          isActive: true,
          lastLoginAt: true,
          lockedUntil: true,
        },
      },
      documents: {
        where: { deletedAt: null },
        include: { upload: { select: { id: true, originalName: true, mime: true, size: true } } },
        orderBy: { createdAt: "desc" },
      },
      history: { orderBy: [{ effectiveDate: "desc" }, { createdAt: "desc" }] },
      evaluations: { orderBy: { evaluatedOn: "desc" } },
      onboardingTasks: { orderBy: { sortOrder: "asc" } },
      offboardingTasks: { orderBy: { sortOrder: "asc" } },
      clearance: true,
      assets: { include: { asset: true }, orderBy: { issuedOn: "desc" } },
      allowances: true,
      leaveRequests: {
        include: { leaveType: { select: { name: true } } },
        orderBy: { startDate: "desc" },
        take: 20,
      },
      leaveBalances: {
        include: { leaveType: { select: { name: true, code: true } } },
        where: { year: Number(toManilaYmd().slice(0, 4)) },
      },
      payslips: {
        include: { run: { include: { period: true } } },
        orderBy: { createdAt: "desc" },
        take: 12,
      },
      attendanceLogs: { orderBy: { timestamp: "desc" }, take: 30 },
      changeRequests: { where: { status: "PENDING" } },
    },
  });
  if (!e) return null;
  const isAdmin = can(user, "hr.viewSensitive");
  const showSalary = can(user, "hr.viewSalary") || user.employeeId === e.id;
  const gov = (v: Uint8Array | null) => {
    const plain = decryptOptional(v);
    return reveal && isAdmin ? (plain ?? "—") : maskValue(plain);
  };
  const today = toManilaYmd();
  const hired = ymdOf(e.dateHired)!;
  const probationEnd = ymdOf(e.probationEndDate);
  return {
    ...e,
    dateHiredYmd: hired,
    probationEndYmd: probationEnd,
    birthDateYmd: ymdOf(e.birthDate),
    tenureLabel: tenure(hired, ymdOf(e.separationDate) ?? today).label,
    deemedRegular: isDeemedRegular(e.status, probationEnd, today),
    sensitive: {
      tin: gov(e.tinEnc),
      sss: gov(e.sssEnc),
      philhealth: gov(e.philhealthEnc),
      pagibig: gov(e.pagibigEnc),
      bankAccount: gov(e.bankAccountEnc),
      revealed: reveal && isAdmin,
      canReveal: isAdmin,
    },
    salary: showSalary
      ? {
          payBasis: e.payBasis,
          monthly: e.basicMonthlyCentavos,
          daily: e.dailyRateCentavos,
          hourly: e.hourlyRateCentavos,
        }
      : null,
    notes: can(user, "hr.manage") ? e.notes : null,
    // Never ship ciphertext to the client
    tinEnc: null,
    sssEnc: null,
    philhealthEnc: null,
    pagibigEnc: null,
    bankAccountEnc: null,
    history: showSalary
      ? e.history
      : e.history.map((h) => (h.type === "SALARY" ? { ...h, before: null, after: null } : h)),
  };
}
export type EmployeeProfile = NonNullable<Awaited<ReturnType<typeof getEmployeeProfile>>>;

export async function getFormOptions() {
  const [departments, positions, schedules, supervisors, roles] = await Promise.all([
    db.department.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, code: true },
    }),
    db.position.findMany({
      where: { isActive: true },
      orderBy: { title: "asc" },
      select: { id: true, title: true, departmentId: true },
    }),
    db.workSchedule.findMany({ select: { id: true, name: true, isDefault: true } }),
    db.employee.findMany({
      where: { deletedAt: null, status: { in: ["REGULAR", "PROBATIONARY", "CONTRACTUAL"] } },
      orderBy: { lastName: "asc" },
      select: { id: true, firstName: true, lastName: true },
    }),
    db.role.findMany({ select: { key: true, label: true }, orderBy: { label: "asc" } }),
  ]);
  return { departments, positions, schedules, supervisors, roles };
}

export type { canViewEmployee };
