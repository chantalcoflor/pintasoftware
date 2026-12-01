"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { issuePasswordReset } from "@/lib/auth/password-reset";
import { hashPassword } from "@/lib/auth/password";
import { requirePermission } from "@/lib/auth/permissions";
import { encryptOptional, randomToken } from "@/lib/crypto";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { sendMail } from "@/lib/email";
import { env } from "@/lib/env";
import { notify } from "@/lib/notify";
import { saveUpload, UploadError } from "@/lib/uploads";

import { generateHrDocument } from "./documents";
import { payProfileFields } from "./pay-profile";
import { afterSeparation, revokeAccessTraces } from "./separation";
import {
  CLEARANCE_TEMPLATE,
  defaultProbationEnd,
  nextEmployeeNo,
  ONBOARDING_TEMPLATE,
  validateNonRegularizationNotice,
  validateProbationEnd,
} from "./rules";
import {
  changeSchema,
  evaluationSchema,
  newEmployeeSchema,
  separationSchema,
  type NewEmployeeInput,
} from "./schemas";

export interface Result<T = undefined> {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  message?: string;
  data?: T;
}

const d = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const fail = (error: string): Result<never> => ({ ok: false, error });
const revalidateEmployee = (id?: string) => {
  revalidatePath("/admin/hr/employees");
  if (id) revalidatePath(`/admin/hr/employees/${id}`);
  revalidatePath("/admin");
};

/** Temporary password that satisfies the policy (shown once / emailed). */
class DuplicateEmployeeNo extends Error {}

function tempPassword(): string {
  return `Pinta-${randomToken(6).replace(/[^A-Za-z0-9]/g, "x")}-${Math.floor(10 + Math.random() * 89)}!`;
}

async function hrManagerIds(): Promise<string[]> {
  const rows = await db.user.findMany({
    where: { isActive: true, role: { permissions: { some: { permissionKey: "hr.manage" } } } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

// ── Create ────────────────────────────────────────────────────────────────────

export async function createEmployeeAction(
  input: NewEmployeeInput,
): Promise<Result<{ id: string; employeeNo: string; tempPassword?: string }>> {
  const { user } = await requirePermission("hr.manage");
  const parsed = newEmployeeSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[i.path.join(".")] ??= i.message;
    return { ok: false, error: "Some fields need attention.", fieldErrors };
  }
  const { personal: p, employment: e, compensation: c, government: g, account: a } = parsed.data;

  let probationEnd: string | null = null;
  if (e.status === "PROBATIONARY") {
    probationEnd = e.probationEndDate ?? defaultProbationEnd(e.dateHired);
    const err = validateProbationEnd(e.dateHired, probationEnd);
    if (err) return { ok: false, error: err, fieldErrors: { "employment.probationEndDate": err } };
  }
  if (a.createAccount) {
    if (!a.email) {
      return {
        ok: false,
        error: "A work email is needed to create a Pinta login.",
        fieldErrors: { "account.email": "Enter an email for the login." },
      };
    }
    if (await db.user.findUnique({ where: { email: a.email.toLowerCase() } })) {
      return {
        ok: false,
        error: "That email already has a Pinta login.",
        fieldErrors: { "account.email": "Already used." },
      };
    }
  }

  const year = Number(e.dateHired.slice(0, 4));
  const password = a.createAccount ? tempPassword() : undefined;
  const passwordHash = password ? await hashPassword(password) : null;
  const rate = c.rate!;

  if (e.employeeNo && (await db.employee.findUnique({ where: { employeeNo: e.employeeNo } }))) {
    return {
      ok: false,
      error: `Employee no. ${e.employeeNo} is already used.`,
      fieldErrors: { "employment.employeeNo": "Already used." },
    };
  }
  const created = await db.$transaction(async (tx) => {
    const existing = await tx.employee.findMany({
      where: { employeeNo: { startsWith: e.employeeNo ? e.employeeNo.slice(0, 4) : String(year) } },
      select: { employeeNo: true },
    });
    if (e.employeeNo && existing.some((x) => x.employeeNo === e.employeeNo)) {
      throw new DuplicateEmployeeNo(e.employeeNo);
    }
    const employeeNo =
      e.employeeNo ??
      nextEmployeeNo(
        year,
        existing.map((x) => x.employeeNo),
      );
    const emp = await tx.employee.create({
      data: {
        employeeNo,
        ...p,
        sex: p.sex ?? null,
        civilStatus: p.civilStatus ?? null,
        birthDate: p.birthDate ? d(p.birthDate) : null,
        birthMonth: p.birthDate ? Number(p.birthDate.slice(5, 7)) : null,
        departmentId: e.departmentId,
        positionId: e.positionId,
        supervisorId: e.supervisorId,
        scheduleId: e.scheduleId,
        status: e.status,
        dateHired: d(e.dateHired),
        probationEndDate: probationEnd ? d(probationEnd) : null,
        regularizationDate: e.status === "REGULAR" ? d(e.dateHired) : null,
        isApplicatorField: e.isApplicatorField,
        payBasis: c.payBasis,
        basicMonthlyCentavos: c.payBasis === "MONTHLY" ? rate : null,
        dailyRateCentavos: c.payBasis === "DAILY" ? rate : null,
        hourlyRateCentavos: c.payBasis === "HOURLY" ? rate : null,
        taxExempt: c.taxExempt,
        tinEnc: encryptOptional(g.tin),
        sssEnc: encryptOptional(g.sss),
        philhealthEnc: encryptOptional(g.philhealth),
        pagibigEnc: encryptOptional(g.pagibig),
        bankName: g.bankName,
        bankAccountEnc: encryptOptional(g.bankAccount),
        onboardingTasks: {
          create: ONBOARDING_TEMPLATE.map((title, i) => ({ title, sortOrder: i })),
        },
        history: {
          create: {
            type: "HIRED",
            effectiveDate: d(e.dateHired),
            after: {
              status: e.status,
              departmentId: e.departmentId,
              positionId: e.positionId,
              payBasis: c.payBasis,
              rateCentavos: rate,
            },
            approvedById: user.id,
          },
        },
        ...(c.allowancePerCutoff
          ? {
              allowances: {
                create: {
                  componentCode: "ALLOWANCE",
                  mode: "FIXED_PER_CUTOFF" as const,
                  amountCentavos: c.allowancePerCutoff,
                  effectiveFrom: d(e.dateHired),
                },
              },
            }
          : {}),
      },
    });
    // Leave balances that need neither regular status nor service months
    // Payroll reads a pay profile: a new hire is in the next run without extra setup
    await tx.payProfile.create({ data: { employeeId: emp.id, ...payProfileFields(c.payBasis, rate) } });
    const leaveTypes = await tx.leaveType.findMany({
      where: {
        isActive: true,
        unlimited: false,
        requiresRegular: false,
        minServiceMonths: 0,
        countsCalendarDays: false,
      },
    });
    for (const lt of leaveTypes) {
      if (lt.genderRestriction && lt.genderRestriction !== p.sex) continue;
      if (Number(lt.defaultDaysPerYear) <= 0) continue;
      await tx.leaveBalance.create({
        data: { employeeId: emp.id, leaveTypeId: lt.id, year, entitled: lt.defaultDaysPerYear },
      });
    }
    if (a.createAccount && passwordHash) {
      await tx.user.create({
        data: {
          email: a.email!.toLowerCase(),
          username: employeeNo,
          name: `${p.firstName} ${p.lastName}`,
          passwordHash,
          roleKey: a.roleKey,
          employeeId: emp.id,
          mustChangePassword: true,
        },
      });
    }
    await audit(
      {
        actorId: user.id,
        action: "CREATE",
        entity: "Employee",
        entityId: emp.id,
        after: { employeeNo, status: e.status },
      },
      tx,
    );
    return emp;
  });

  if (password && a.email) {
    await sendMail({
      to: a.email,
      subject: "Your Pinta account",
      text: `Welcome to CPPMI, ${p.firstName}!\n\nYour Pinta login:\n  Username / employee no.: ${created.employeeNo}\n  Temporary password: ${password}\n\nSign in at ${env().APP_URL}/login. You'll be asked to choose your own password.`,
    });
  }
  revalidateEmployee();
  return {
    ok: true,
    message: `Added ${p.firstName} ${p.lastName} (${created.employeeNo}).`,
    data: { id: created.id, employeeNo: created.employeeNo, tempPassword: password },
  };
}

// ── Sensitive fields ─────────────────────────────────────────────────────────

/** Logs READ_SENSITIVE; the profile page then re-renders with ?reveal=1. */
export async function revealSensitiveAction(employeeId: string): Promise<Result> {
  const { user } = await requirePermission("hr.viewSensitive");
  await audit({
    actorId: user.id,
    action: "READ_SENSITIVE",
    entity: "Employee",
    entityId: employeeId,
    after: { fields: ["tin", "sss", "philhealth", "pagibig", "bankAccount"] },
  });
  return { ok: true };
}

const govUpdate = z.object({
  employeeId: z.string(),
  tin: z.string().max(20).optional(),
  sss: z.string().max(20).optional(),
  philhealth: z.string().max(20).optional(),
  pagibig: z.string().max(20).optional(),
  bankName: z.string().max(60).optional(),
  bankAccount: z.string().max(30).optional(),
});

/** Only the fields that were filled in are replaced. */
export async function updateGovernmentIdsAction(input: z.input<typeof govUpdate>): Promise<Result> {
  const { user } = await requirePermission("hr.viewSensitive");
  const v = govUpdate.parse(input);
  const data: Prisma.EmployeeUpdateInput = {};
  if (v.tin) data.tinEnc = encryptOptional(v.tin);
  if (v.sss) data.sssEnc = encryptOptional(v.sss);
  if (v.philhealth) data.philhealthEnc = encryptOptional(v.philhealth);
  if (v.pagibig) data.pagibigEnc = encryptOptional(v.pagibig);
  if (v.bankAccount) data.bankAccountEnc = encryptOptional(v.bankAccount);
  if (v.bankName !== undefined) data.bankName = v.bankName || null;
  await db.employee.update({ where: { id: v.employeeId }, data });
  await audit({
    actorId: user.id,
    action: "UPDATE",
    entity: "Employee",
    entityId: v.employeeId,
    after: { governmentIds: Object.keys(data) },
  });
  revalidateEmployee(v.employeeId);
  return { ok: true, message: "Saved." };
}

// ── Personal details ─────────────────────────────────────────────────────────

const personalUpdate = z.object({
  employeeId: z.string(),
  address: z.string().max(300).optional(),
  mobile: z.string().max(20).optional(),
  personalEmail: z.string().max(120).optional(),
  emergencyContactName: z.string().max(120).optional(),
  emergencyContactRelation: z.string().max(40).optional(),
  emergencyContactPhone: z.string().max(20).optional(),
  nickname: z.string().max(40).optional(),
  supervisorId: z.string().optional(),
  scheduleId: z.string().optional(),
  isApplicatorField: z.boolean().optional(),
  notes: z.string().max(5000).optional(),
});

export async function updateEmployeeAction(input: z.input<typeof personalUpdate>): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const { employeeId, ...rest } = personalUpdate.parse(input);
  if (rest.supervisorId === employeeId) return fail("An employee can't supervise themselves.");
  const before = await db.employee.findUniqueOrThrow({ where: { id: employeeId } });
  const data = Object.fromEntries(
    Object.entries(rest).map(([k, v]) => [k, v === "" ? null : v]),
  ) as Prisma.EmployeeUncheckedUpdateInput;
  await db.employee.update({ where: { id: employeeId }, data });
  await audit({
    actorId: user.id,
    action: "UPDATE",
    entity: "Employee",
    entityId: employeeId,
    before: Object.fromEntries(Object.keys(rest).map((k) => [k, before[k as keyof typeof before]])),
    after: rest,
  });
  revalidateEmployee(employeeId);
  return { ok: true, message: "Saved." };
}

// ── Status / position / salary changes ───────────────────────────────────────

export async function changeEmploymentAction(input: z.input<typeof changeSchema>): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const parsed = changeSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  const v = parsed.data;
  const emp = await db.employee.findUniqueOrThrow({ where: { id: v.employeeId } });
  const entries: Prisma.EmploymentHistoryCreateManyInput[] = [];
  const data: Prisma.EmployeeUncheckedUpdateInput = {};
  const eff = d(v.effectiveDate);
  const base = { employeeId: emp.id, effectiveDate: eff, reason: v.reason, approvedById: user.id };

  if (v.status && v.status !== emp.status) {
    entries.push({
      ...base,
      type: "STATUS",
      before: { status: emp.status },
      after: { status: v.status },
    });
    data.status = v.status;
    if (v.status === "REGULAR") data.regularizationDate = eff;
  }
  if (v.positionId && v.positionId !== emp.positionId) {
    entries.push({
      ...base,
      type: "POSITION",
      before: { positionId: emp.positionId },
      after: { positionId: v.positionId },
    });
    data.positionId = v.positionId;
  }
  if (v.departmentId && v.departmentId !== emp.departmentId) {
    entries.push({
      ...base,
      type: "DEPARTMENT",
      before: { departmentId: emp.departmentId },
      after: { departmentId: v.departmentId },
    });
    data.departmentId = v.departmentId;
  }
  if (v.payBasis && v.rate) {
    const before = {
      payBasis: emp.payBasis,
      rateCentavos: emp.basicMonthlyCentavos ?? emp.dailyRateCentavos ?? emp.hourlyRateCentavos,
    };
    if (before.payBasis !== v.payBasis || before.rateCentavos !== v.rate) {
      entries.push({
        ...base,
        type: "SALARY",
        before,
        after: { payBasis: v.payBasis, rateCentavos: v.rate },
      });
      data.payBasis = v.payBasis;
      data.basicMonthlyCentavos = v.payBasis === "MONTHLY" ? v.rate : null;
      data.dailyRateCentavos = v.payBasis === "DAILY" ? v.rate : null;
      data.hourlyRateCentavos = v.payBasis === "HOURLY" ? v.rate : null;
    }
  }
  if (!entries.length) return fail("Nothing changed.");
  const pay = v.payBasis && v.rate && data.payBasis ? payProfileFields(v.payBasis, v.rate) : null;
  await db.$transaction([
    db.employee.update({ where: { id: emp.id }, data }),
    db.employmentHistory.createMany({ data: entries }),
    // Keep payroll's pay profile in step with the new rate (payment method and cut-off stay as set)
    ...(pay ? [db.payProfile.upsert({ where: { employeeId: emp.id }, create: { employeeId: emp.id, ...pay }, update: pay })] : []),
  ]);
  await audit({
    actorId: user.id,
    action: "UPDATE",
    entity: "Employee",
    entityId: emp.id,
    after: { changes: entries.map((x) => x.type), reason: v.reason },
  });
  revalidateEmployee(emp.id);
  return { ok: true, message: "Employment change recorded." };
}

// ── Probation ────────────────────────────────────────────────────────────────

export async function saveEvaluationAction(
  input: z.input<typeof evaluationSchema>,
): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const parsed = evaluationSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  const v = parsed.data;
  const avg = v.scores.reduce((s, x) => s + x.score, 0) / v.scores.length;
  const ev = await db.probationEvaluation.create({
    data: {
      employeeId: v.employeeId,
      month: v.month,
      evaluatedOn: d(v.evaluatedOn),
      scores: v.scores,
      averageScore: Math.round(avg * 100) / 100,
      comments: v.comments,
      recommendation: v.recommendation ?? null,
      decidedById: user.id,
    },
  });
  await audit({
    actorId: user.id,
    action: "CREATE",
    entity: "ProbationEvaluation",
    entityId: ev.id,
    after: { month: v.month, average: avg, recommendation: v.recommendation },
  });
  revalidateEmployee(v.employeeId);
  return { ok: true, message: "Evaluation saved." };
}

function dayAfter(date: Date): string {
  const x = new Date(date);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}

/** REGULAR status, history row, Notice of Regularization PDF, notification, regular-only leave. */
export async function regularizeAction(
  employeeId: string,
  effectiveDate?: string,
  deemed = false,
): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const emp = await db.employee.findUniqueOrThrow({
    where: { id: employeeId },
    include: { user: { select: { id: true } } },
  });
  if (emp.status !== "PROBATIONARY") return fail("Only probationary employees can be regularized.");
  const eff =
    effectiveDate ??
    (deemed && emp.probationEndDate ? dayAfter(emp.probationEndDate) : toManilaYmd());
  const year = Number(eff.slice(0, 4));
  await db.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id: emp.id },
      data: { status: "REGULAR", regularizationDate: d(eff) },
    });
    await tx.employmentHistory.create({
      data: {
        employeeId: emp.id,
        type: "REGULARIZED",
        effectiveDate: d(eff),
        before: { status: "PROBATIONARY" },
        after: { status: "REGULAR" },
        reason: deemed
          ? "Deemed regular: probation ended without a decision (Labor Code Art. 296)"
          : "Passed probation",
        approvedById: user.id,
      },
    });
    const types = await tx.leaveType.findMany({
      where: { isActive: true, requiresRegular: true, unlimited: false },
    });
    for (const lt of types) {
      await tx.leaveBalance.upsert({
        where: { employeeId_leaveTypeId_year: { employeeId: emp.id, leaveTypeId: lt.id, year } },
        create: { employeeId: emp.id, leaveTypeId: lt.id, year, entitled: lt.defaultDaysPerYear },
        update: {},
      });
    }
    await audit(
      {
        actorId: user.id,
        action: "UPDATE",
        entity: "Employee",
        entityId: emp.id,
        before: { status: "PROBATIONARY" },
        after: { status: "REGULAR", deemed },
      },
      tx,
    );
  });
  await generateHrDocument({
    templateKey: "NOTICE_OF_REGULARIZATION",
    employeeId: emp.id,
    actorId: user.id,
    extra: { effectiveDate: eff },
  });
  if (emp.user) {
    await notify([emp.user.id], {
      kind: "hr.regularized",
      title: "You're now a regular employee",
      body: `Effective ${eff}. Congratulations!`,
      href: "/me/profile",
      email: true,
    });
  }
  revalidateEmployee(emp.id);
  return { ok: true, message: "Regularized. The notice was added to the 201 file." };
}

export async function doNotRegularizeAction(
  employeeId: string,
  noticeDate: string,
  reason: string,
): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const emp = await db.employee.findUniqueOrThrow({ where: { id: employeeId } });
  if (emp.status !== "PROBATIONARY" || !emp.probationEndDate) {
    return fail("Only probationary employees with a probation end date.");
  }
  const end = emp.probationEndDate.toISOString().slice(0, 10);
  const err = validateNonRegularizationNotice(noticeDate, end);
  if (err) return fail(err);
  if (reason.trim().length < 10)
    return fail("Explain which standards weren't met (at least a sentence).");
  await db.probationEvaluation.create({
    data: {
      employeeId,
      month: 6,
      evaluatedOn: d(noticeDate),
      scores: [],
      comments: reason,
      recommendation: "DO_NOT_REGULARIZE",
      noticeDate: d(noticeDate),
      decidedById: user.id,
      decidedAt: new Date(),
    },
  });
  await generateHrDocument({
    templateKey: "NOTICE_OF_NON_REGULARIZATION",
    employeeId,
    actorId: user.id,
    extra: { noticeDate, reason, probationEnd: end },
  });
  await audit({
    actorId: user.id,
    action: "UPDATE",
    entity: "Employee",
    entityId: employeeId,
    after: { decision: "DO_NOT_REGULARIZE", noticeDate },
  });
  revalidateEmployee(employeeId);
  return {
    ok: true,
    message:
      "Decision recorded and notice generated. Separate the employee on the last day of probation.",
  };
}

// ── Separation / delete ──────────────────────────────────────────────────────

const SEPARATION_STATUS = {
  RESIGNATION: "RESIGNED",
  END_OF_CONTRACT: "RESIGNED",
  DECEASED: "RESIGNED",
  RETIREMENT: "RETIRED",
  TERMINATION_JUST_CAUSE: "TERMINATED",
  TERMINATION_AUTHORIZED_CAUSE: "TERMINATED",
} as const;

export async function separateAction(input: z.input<typeof separationSchema>): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const parsed = separationSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  const v = parsed.data;
  const status = SEPARATION_STATUS[v.reason];
  const emp = await db.employee.findUniqueOrThrow({
    where: { id: v.employeeId },
    include: { user: true },
  });
  await db.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id: emp.id },
      data: { status, separationDate: d(v.lastWorkingDay), separationReason: v.reason },
    });
    await tx.clearance.upsert({
      where: { employeeId: emp.id },
      create: {
        employeeId: emp.id,
        reason: v.reason,
        lastWorkingDay: d(v.lastWorkingDay),
        noticeGivenOn: v.noticeGivenOn ? d(v.noticeGivenOn) : null,
        noticeReceivedOn: v.noticeReceivedOn ? d(v.noticeReceivedOn) : null,
        remarks: v.remarks,
        checklist: CLEARANCE_TEMPLATE.map((item) => ({ item, done: false })),
      },
      update: { reason: v.reason, lastWorkingDay: d(v.lastWorkingDay), remarks: v.remarks },
    });
    await tx.offboardingTask.createMany({
      data: CLEARANCE_TEMPLATE.map((title, i) => ({
        employeeId: emp.id,
        title,
        sortOrder: i,
        dueDate: d(v.lastWorkingDay),
      })),
    });
    // Stage 13: one task per asset or PPE item still issued to them
    const issued = await tx.assetAssignment.findMany({ where: { employeeId: emp.id, returnedOn: null }, include: { asset: true } });
    if (issued.length) {
      await tx.offboardingTask.createMany({
        data: issued.map((a, i) => ({ employeeId: emp.id, title: `Return ${a.asset.name} (${a.asset.tag})`, sortOrder: CLEARANCE_TEMPLATE.length + i, dueDate: d(v.lastWorkingDay) })),
      });
    }
    await tx.employmentHistory.create({
      data: {
        employeeId: emp.id,
        type: "SEPARATED",
        effectiveDate: d(v.lastWorkingDay),
        before: { status: emp.status },
        after: { status, reason: v.reason },
        reason: v.remarks,
        approvedById: user.id,
      },
    });
    // The login stays active until the last working day; the daily HR job deactivates it then.
    if (emp.user && v.lastWorkingDay <= toManilaYmd()) {
      await tx.user.update({ where: { id: emp.user.id }, data: { isActive: false } });
      await tx.session.deleteMany({ where: { userId: emp.user.id } });
    }
    await audit(
      {
        actorId: user.id,
        action: "UPDATE",
        entity: "Employee",
        entityId: emp.id,
        before: { status: emp.status },
        after: { status, separation: v },
      },
      tx,
    );
  });
  const followUp = await afterSeparation(emp.id, v.lastWorkingDay, user.id);
  if (emp.user && v.lastWorkingDay <= toManilaYmd()) await revokeAccessTraces(emp.user.id);
  revalidateEmployee(emp.id);
  return {
    ok: true,
    message: `Separation recorded. Clearance checklist created; their last cut-off is paid in payroll.${followUp.length ? ` Also: ${followUp.join("; ")}.` : ""}`,
  };
}

/** Only for records created by mistake with no payroll history; confirm by typing the employee no. */
export async function hardDeleteEmployeeAction(
  employeeId: string,
  confirmNo: string,
): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const emp = await db.employee.findUniqueOrThrow({
    where: { id: employeeId },
    include: { _count: { select: { payslips: true, loanEntries: true } }, user: true },
  });
  if (confirmNo.trim() !== emp.employeeNo)
    return fail("Type the employee number exactly to confirm.");
  if (emp._count.payslips || emp._count.loanEntries)
    return fail("This employee has payroll history. Separate them instead.");
  await db.$transaction(async (tx) => {
    if (emp.user) await tx.user.delete({ where: { id: emp.user.id } });
    await tx.employee.delete({ where: { id: emp.id } });
    await audit(
      {
        actorId: user.id,
        action: "DELETE",
        entity: "Employee",
        entityId: emp.id,
        before: { employeeNo: emp.employeeNo, name: `${emp.firstName} ${emp.lastName}` },
      },
      tx,
    );
  });
  revalidateEmployee();
  return { ok: true, message: "Employee record deleted." };
}

// ── 201 documents, checklists, login ─────────────────────────────────────────

const DOC_TYPES = [
  "RESUME",
  "CONTRACT",
  "NBI",
  "MEDICAL",
  "ID",
  "TOR",
  "BIRTH_CERT",
  "MEMO",
  "EVALUATION",
  "OTHER",
] as const;

export async function uploadDocumentAction(formData: FormData): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const employeeId = z.string().min(1).parse(formData.get("employeeId"));
  const type = z.enum(DOC_TYPES).parse(formData.get("type"));
  const expiresAt = String(formData.get("expiresAt") ?? "") || null;
  const title = String(formData.get("title") ?? "").trim() || null;
  try {
    const upload = await saveUpload(formData.get("file") as File, {
      ownerId: user.id,
      folder: `201/${employeeId}`,
    });
    const doc = await db.employeeDocument.create({
      data: {
        employeeId,
        type,
        title,
        uploadId: upload.id,
        expiresAt: expiresAt ? d(expiresAt) : null,
      },
    });
    await audit({
      actorId: user.id,
      action: "CREATE",
      entity: "EmployeeDocument",
      entityId: doc.id,
      after: { type, name: upload.originalName },
    });
  } catch (e) {
    if (e instanceof UploadError) return fail(e.message);
    throw e;
  }
  revalidateEmployee(employeeId);
  return { ok: true, message: "Document added to the 201 file." };
}

export async function deleteDocumentAction(documentId: string): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const doc = await db.employeeDocument.update({
    where: { id: documentId },
    data: { deletedAt: new Date() },
  });
  await audit({ actorId: user.id, action: "DELETE", entity: "EmployeeDocument", entityId: doc.id });
  revalidateEmployee(doc.employeeId);
  return { ok: true, message: "Document removed." };
}

export async function toggleTaskAction(
  kind: "onboarding" | "offboarding",
  taskId: string,
  done: boolean,
): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const data = { doneAt: done ? new Date() : null, doneById: done ? user.id : null };
  const t =
    kind === "onboarding"
      ? await db.onboardingTask.update({ where: { id: taskId }, data })
      : await db.offboardingTask.update({ where: { id: taskId }, data });
  await audit({
    actorId: user.id,
    action: "UPDATE",
    entity: kind === "onboarding" ? "OnboardingTask" : "OffboardingTask",
    entityId: taskId,
    after: { done },
  });
  revalidateEmployee(t.employeeId);
  return { ok: true };
}

export async function resetLoginAction(employeeId: string): Promise<Result> {
  const { user } = await requirePermission(["hr.manage", "it.users"]);
  const u = await db.user.findUnique({ where: { employeeId } });
  if (!u) return fail("This employee has no Pinta login yet.");
  await db.user.update({
    where: { id: u.id },
    data: { mustChangePassword: true, failedLoginCount: 0, lockedUntil: null },
  });
  await issuePasswordReset(u.id, user.id);
  return { ok: true, message: `A reset link was emailed to ${u.email}.` };
}

export async function createLoginAction(
  employeeId: string,
  email: string,
  roleKey = "APPLICATOR",
): Promise<Result<{ tempPassword: string }>> {
  const { user } = await requirePermission("hr.manage");
  const emp = await db.employee.findUniqueOrThrow({
    where: { id: employeeId },
    include: { user: true },
  });
  if (emp.user) return fail("This employee already has a login.");
  const parsed = z.email().safeParse(email.trim().toLowerCase());
  if (!parsed.success) return fail("Enter a valid email.");
  if (await db.user.findUnique({ where: { email: parsed.data } }))
    return fail("That email already has a login.");
  if (await db.user.findUnique({ where: { username: emp.employeeNo } }))
    return fail("A login with this employee number already exists.");
  const password = tempPassword();
  const created = await db.user.create({
    data: {
      email: parsed.data,
      username: emp.employeeNo,
      name: `${emp.firstName} ${emp.lastName}`,
      passwordHash: await hashPassword(password),
      roleKey,
      employeeId,
      mustChangePassword: true,
    },
  });
  await audit({
    actorId: user.id,
    action: "CREATE",
    entity: "User",
    entityId: created.id,
    after: { employeeId, roleKey },
  });
  await sendMail({
    to: parsed.data,
    subject: "Your Pinta account",
    text: `Your Pinta login:\n  Username: ${emp.employeeNo}\n  Temporary password: ${password}\n\nSign in at ${env().APP_URL}/login.`,
  });
  revalidateEmployee(employeeId);
  return { ok: true, message: "Login created and emailed.", data: { tempPassword: password } };
}

// ── Self-service change requests ─────────────────────────────────────────────

const CHANGEABLE = [
  "address",
  "mobile",
  "personalEmail",
  "emergencyContactName",
  "emergencyContactRelation",
  "emergencyContactPhone",
  "bankName",
  "bankAccount",
] as const;

export async function requestProfileChangeAction(
  input: Partial<Record<(typeof CHANGEABLE)[number], string>> & { reason?: string },
): Promise<Result> {
  const { user } = await requirePermission();
  if (!user.employeeId) return fail("Your account isn't linked to an employee record.");
  const changes: Record<string, string> = {};
  for (const k of CHANGEABLE) {
    const v = input[k]?.trim();
    if (!v) continue;
    // Bank account numbers are encrypted before they're stored, even while pending.
    changes[k] =
      k === "bankAccount" ? Buffer.from(encryptOptional(v)!).toString("base64") : v.slice(0, 300);
  }
  if (!Object.keys(changes).length) return fail("Change at least one field.");
  const req = await db.profileChangeRequest.create({
    data: { employeeId: user.employeeId, changes, reason: input.reason?.slice(0, 500) },
  });
  await audit({
    actorId: user.id,
    action: "CREATE",
    entity: "ProfileChangeRequest",
    entityId: req.id,
    after: { fields: Object.keys(changes) },
  });
  await notify(await hrManagerIds(), {
    kind: "hr.change_request",
    title: "Profile change request",
    body: `${user.name} asked to update ${Object.keys(changes).join(", ")}.`,
    href: "/admin/hr/requests",
  });
  revalidatePath("/me/profile");
  return { ok: true, message: "Sent to HR for approval." };
}

export async function decideProfileChangeAction(
  requestId: string,
  approve: boolean,
  note?: string,
): Promise<Result> {
  const { user } = await requirePermission("hr.manage");
  const req = await db.profileChangeRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: { employee: { include: { user: { select: { id: true } } } } },
  });
  if (req.status !== "PENDING") return fail("Already decided.");
  await db.$transaction(async (tx) => {
    if (approve) {
      const c = req.changes as Record<string, string>;
      const data: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(c)) {
        if (k === "bankAccount") data.bankAccountEnc = new Uint8Array(Buffer.from(v, "base64"));
        else data[k] = v;
      }
      await tx.employee.update({
        where: { id: req.employeeId },
        data: data as Prisma.EmployeeUpdateInput,
      });
    }
    await tx.profileChangeRequest.update({
      where: { id: req.id },
      data: {
        status: approve ? "APPROVED" : "REJECTED",
        decidedById: user.id,
        decidedAt: new Date(),
        decisionNote: note ?? null,
      },
    });
    await audit(
      {
        actorId: user.id,
        action: approve ? "APPROVE" : "REJECT",
        entity: "ProfileChangeRequest",
        entityId: req.id,
        after: { fields: Object.keys(req.changes as object) },
      },
      tx,
    );
  });
  if (req.employee.user) {
    await notify([req.employee.user.id], {
      kind: "hr.change_request",
      title: approve ? "Your profile update was approved" : "Your profile update wasn't approved",
      body: note,
      href: "/me/profile",
    });
  }
  revalidatePath("/admin/hr/requests");
  return { ok: true, message: approve ? "Approved and applied." : "Rejected." };
}

export async function generateDocumentAction(
  templateKey: string,
  employeeId: string,
  extra: Record<string, string> = {},
): Promise<Result<{ uploadId: string }>> {
  const { user } = await requirePermission("hr.manage");
  const uploadId = await generateHrDocument({ templateKey, employeeId, actorId: user.id, extra });
  revalidateEmployee(employeeId);
  return { ok: true, message: "Document generated and saved to the 201 file.", data: { uploadId } };
}

/** An employee asks HR for a Certificate of Employment (tracked as a self-service request since Stage 12). */
export async function requestCoeAction(purpose: string): Promise<Result> {
  const { requestCoeAction: request } = await import("@/modules/me/actions");
  return request(purpose);
}
