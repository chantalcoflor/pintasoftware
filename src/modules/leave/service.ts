import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { eachDay, formatManila, toManilaYmd, type Ymd } from "@/lib/dates";
import { notify } from "@/lib/notify";

import { available, countLeaveDays, isoWeekday, monthsOfService, overlaps } from "./rules";

const d = (ymd: Ymd) => new Date(`${ymd}T00:00:00Z`);
const ymdOf = (x: Date) => x.toISOString().slice(0, 10);

export class LeaveError extends Error {}

/** Rest days (ISO weekdays) from the employee's schedule; CPPMI default is Sunday. */
export async function restDaysFor(employeeId: string): Promise<number[]> {
  const e = await db.employee.findUnique({ where: { id: employeeId }, select: { schedule: { select: { restDays: true } } } });
  return e?.schedule?.restDays?.length ? e.schedule.restDays : [7];
}

export async function holidaysBetween(start: Ymd, end: Ymd): Promise<Set<Ymd>> {
  const rows = await db.holiday.findMany({
    where: { date: { gte: d(start), lte: d(end) }, type: { not: "SPECIAL_WORKING" } },
    select: { date: true },
  });
  return new Set(rows.map((r) => ymdOf(r.date)));
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.setting.findUnique({ where: { key } });
  return (s?.value as T) ?? fallback;
}

export interface FileLeaveInput {
  employeeId: string;
  leaveTypeId: string;
  start: Ymd;
  end: Ymd;
  halfDay: "AM" | "PM" | null;
  reason: string | null;
  attachmentUploadId: string | null;
}

/** Days and balance preview (also used by the form before submitting). */
export async function previewLeave(input: Omit<FileLeaveInput, "reason" | "attachmentUploadId">) {
  const [type, emp, restDays, holidays] = await Promise.all([
    db.leaveType.findUniqueOrThrow({ where: { id: input.leaveTypeId } }),
    db.employee.findUniqueOrThrow({ where: { id: input.employeeId }, select: { sex: true, status: true, dateHired: true } }),
    restDaysFor(input.employeeId),
    holidaysBetween(input.start, input.end),
  ]);
  const days = countLeaveDays({ start: input.start, end: input.end, halfDay: input.halfDay, restDays, holidays, calendarDays: type.countsCalendarDays });
  const year = Number(input.start.slice(0, 4));
  const bal = await db.leaveBalance.findUnique({
    where: { employeeId_leaveTypeId_year: { employeeId: input.employeeId, leaveTypeId: input.leaveTypeId, year } },
  });
  const before = bal
    ? available({ entitled: +bal.entitled, carriedOver: +bal.carriedOver, adjusted: +bal.adjusted, used: +bal.used, pending: +bal.pending, converted: +bal.converted })
    : 0;
  return {
    type,
    days,
    balanceBefore: type.unlimited ? null : before,
    balanceAfter: type.unlimited ? null : before - days,
    excluded: eachDay(input.start, input.end).filter((x) => restDays.includes(isoWeekday(x)) || holidays.has(x)),
    employee: emp,
  };
}

/** Validates and files a leave request; reserves the days as `pending` on the balance. */
export async function fileLeave(actorId: string, input: FileLeaveInput) {
  if (input.end < input.start) throw new LeaveError("The end date is before the start date.");
  const p = await previewLeave(input);
  const { type, days, employee } = p;
  if (!type.isActive) throw new LeaveError("This leave type isn't available.");
  if (days <= 0) throw new LeaveError("Those dates are rest days or holidays; no leave is needed.");
  if (type.genderRestriction && employee.sex !== type.genderRestriction) throw new LeaveError(`${type.name} isn't available for this employee.`);
  if (type.requiresRegular && employee.status !== "REGULAR") throw new LeaveError(`${type.name} is for regular employees.`);
  if (type.minServiceMonths && monthsOfService(ymdOf(employee.dateHired), input.start) < type.minServiceMonths) {
    throw new LeaveError(`${type.name} needs ${type.minServiceMonths} months of service.`);
  }
  if (!type.unlimited && (p.balanceAfter ?? 0) < 0) {
    throw new LeaveError(`Not enough ${type.name} left: ${p.balanceBefore} day(s) available, ${days} requested. File the rest as leave without pay.`);
  }
  if (type.requiresAttachmentAfterDays !== null && days > type.requiresAttachmentAfterDays && !input.attachmentUploadId) {
    throw new LeaveError(`Attach a supporting document (e.g. medical certificate) for more than ${type.requiresAttachmentAfterDays} day(s).`);
  }
  const existing = await db.leaveRequest.findMany({
    where: { employeeId: input.employeeId, status: { in: ["PENDING", "SUPERVISOR_APPROVED", "APPROVED"] }, startDate: { lte: d(input.end) }, endDate: { gte: d(input.start) } },
  });
  if (existing.some((x) => overlaps({ start: ymdOf(x.startDate), end: ymdOf(x.endDate) }, input))) {
    throw new LeaveError("You already have leave filed on some of these dates.");
  }

  const year = Number(input.start.slice(0, 4));
  const req = await db.$transaction(async (tx) => {
    const r = await tx.leaveRequest.create({
      data: {
        employeeId: input.employeeId,
        leaveTypeId: input.leaveTypeId,
        startDate: d(input.start),
        endDate: d(input.end),
        halfDay: input.halfDay,
        days,
        reason: input.reason,
        attachmentUploadId: input.attachmentUploadId,
      },
    });
    if (!type.unlimited) {
      await tx.leaveBalance.upsert({
        where: { employeeId_leaveTypeId_year: { employeeId: input.employeeId, leaveTypeId: input.leaveTypeId, year } },
        create: { employeeId: input.employeeId, leaveTypeId: input.leaveTypeId, year, pending: days },
        update: { pending: { increment: days } },
      });
    }
    await audit({ actorId, action: "CREATE", entity: "LeaveRequest", entityId: r.id, after: { type: type.code, start: input.start, end: input.end, days } }, tx);
    return r;
  });

  // Notify approvers: the supervisor first when the two-step flow is on, else HR.
  const twoStep = await getSetting("leave.supervisorApproval", false);
  const emp = await db.employee.findUniqueOrThrow({
    where: { id: input.employeeId },
    select: { firstName: true, lastName: true, supervisor: { select: { user: { select: { id: true } } } } },
  });
  const supervisorUser = emp.supervisor?.user?.id;
  const hr = await db.user.findMany({ where: { isActive: true, role: { permissions: { some: { permissionKey: "leave.approve" } } } }, select: { id: true } });
  const to = twoStep && supervisorUser ? [supervisorUser] : hr.map((u) => u.id);
  await notify(to, {
    kind: "leave.filed",
    title: `Leave request: ${emp.firstName} ${emp.lastName}`,
    body: `${type.name} · ${formatManila(input.start)}${input.end !== input.start ? ` – ${formatManila(input.end)}` : ""} · ${days} day(s)`,
    href: twoStep && supervisorUser ? "/me/approvals" : "/admin/leave",
  });
  return req;
}

/** Applicant cancels while pending; HR may cancel an approved leave (restores the balance). */
export async function cancelLeave(actorId: string, leaveId: string, asHr: boolean) {
  const l = await db.leaveRequest.findUniqueOrThrow({ where: { id: leaveId }, include: { leaveType: true } });
  const pending = l.status === "PENDING" || l.status === "SUPERVISOR_APPROVED";
  if (!pending && !(asHr && l.status === "APPROVED")) throw new LeaveError("Only pending leave can be cancelled; ask HR to cancel approved leave.");
  const year = l.startDate.getUTCFullYear();
  await db.$transaction(async (tx) => {
    await tx.leaveRequest.update({ where: { id: l.id }, data: { status: "CANCELLED", cancelledById: actorId, cancelledAt: new Date() } });
    if (!l.leaveType.unlimited) {
      const bal = await tx.leaveBalance.findUnique({ where: { employeeId_leaveTypeId_year: { employeeId: l.employeeId, leaveTypeId: l.leaveTypeId, year } } });
      if (bal) {
        const field = pending ? "pending" : "used";
        const next = Prisma.Decimal.max(new Prisma.Decimal(0), bal[field].minus(l.days));
        await tx.leaveBalance.update({ where: { id: bal.id }, data: { [field]: next } });
      }
    }
    if (l.status === "APPROVED") {
      await tx.timesheet.updateMany({
        where: { employeeId: l.employeeId, date: { gte: l.startDate, lte: l.endDate }, lockedAt: null },
        data: { onLeave: false, hoursLeave: 0 },
      });
    }
    await audit({ actorId, action: "UPDATE", entity: "LeaveRequest", entityId: l.id, before: { status: l.status }, after: { status: "CANCELLED" } }, tx);
  });
}

/** Mark approved paid leave on the timesheet days (8 h, or 4 h for a half day). */
export async function markLeaveOnTimesheets(leaveId: string) {
  const l = await db.leaveRequest.findUniqueOrThrow({ where: { id: leaveId }, include: { leaveType: true } });
  const restDays = await restDaysFor(l.employeeId);
  const start = ymdOf(l.startDate);
  const end = ymdOf(l.endDate);
  const holidays = await holidaysBetween(start, end);
  const hours = l.halfDay ? 4 : 8;
  for (const day of eachDay(start, end)) {
    if (!l.leaveType.countsCalendarDays && (restDays.includes(isoWeekday(day)) || holidays.has(day))) continue;
    await db.timesheet.upsert({
      where: { employeeId_date: { employeeId: l.employeeId, date: d(day) } },
      create: { employeeId: l.employeeId, date: d(day), onLeave: true, hoursLeave: l.leaveType.paid ? hours : 0 },
      update: { onLeave: true, hoursLeave: l.leaveType.paid ? hours : 0, isAbsent: false },
    });
  }
}

/** Supervisor's first-step approval (two-step flow). */
export async function supervisorApprove(actorUserId: string, actorEmployeeId: string, leaveId: string) {
  const l = await db.leaveRequest.findUniqueOrThrow({ where: { id: leaveId }, include: { employee: { select: { supervisorId: true } } } });
  if (l.employee.supervisorId !== actorEmployeeId) throw new LeaveError("Only the employee's supervisor can do this step.");
  if (l.status !== "PENDING") throw new LeaveError("This request isn't waiting for the supervisor.");
  await db.leaveRequest.update({ where: { id: l.id }, data: { status: "SUPERVISOR_APPROVED", supervisorApprovedById: actorUserId, supervisorApprovedAt: new Date() } });
  await audit({ actorId: actorUserId, action: "APPROVE", entity: "LeaveRequest", entityId: l.id, after: { step: "supervisor" } });
  const hr = await db.user.findMany({ where: { isActive: true, role: { permissions: { some: { permissionKey: "leave.approve" } } } }, select: { id: true } });
  await notify(hr.map((u) => u.id), { kind: "leave.filed", title: "Leave ready for HR approval", href: "/admin/leave" });
}

/** Manual balance adjustment with a reason (audited). */
export async function adjustBalance(actorId: string, balanceId: string, delta: number, reason: string) {
  if (!reason.trim()) throw new LeaveError("Give a reason for the adjustment.");
  if (!Number.isFinite(delta) || delta === 0 || Math.round(delta * 2) !== delta * 2) throw new LeaveError("Adjust in half-day steps, e.g. 1 or -0.5.");
  const before = await db.leaveBalance.findUniqueOrThrow({ where: { id: balanceId } });
  const after = await db.leaveBalance.update({ where: { id: balanceId }, data: { adjusted: { increment: delta } } });
  await audit({ actorId, action: "UPDATE", entity: "LeaveBalance", entityId: balanceId, before: { adjusted: before.adjusted }, after: { adjusted: after.adjusted, delta, reason } });
}

/** Today for defaults. */
export const today = () => toManilaYmd();

/**
 * Open a leave year: create each active employee's balances for `year`, prorated for
 * hires during the year, honouring service requirements, with unused days carried
 * over from the previous year up to the type's cap. Idempotent (skips existing rows).
 */
export async function openLeaveYear(actorId: string, year: number) {
  const asOf = `${year}-01-01`;
  const [types, employees] = await Promise.all([
    db.leaveType.findMany({ where: { isActive: true, unlimited: false, countsCalendarDays: false } }),
    db.employee.findMany({
      where: { deletedAt: null, status: { in: ["PROBATIONARY", "REGULAR", "CONTRACTUAL", "PROJECT_BASED"] } },
      select: { id: true, sex: true, status: true, dateHired: true, birthMonth: true },
    }),
  ]);
  const { entitlement, carryOver, available: avail, monthsOfService: mos } = await import("./rules");
  let created = 0;
  for (const e of employees) {
    const hired = ymdOf(e.dateHired);
    for (const t of types) {
      if (Number(t.defaultDaysPerYear) <= 0) continue;
      if (t.genderRestriction && t.genderRestriction !== e.sex) continue;
      if (t.requiresRegular && e.status !== "REGULAR") continue;
      if (t.code === "BDAY" && !e.birthMonth) continue;
      // Service requirement: eligible during the year once months of service are reached.
      if (t.minServiceMonths && mos(hired, `${year}-12-31`) < t.minServiceMonths) continue;
      const exists = await db.leaveBalance.findUnique({ where: { employeeId_leaveTypeId_year: { employeeId: e.id, leaveTypeId: t.id, year } } });
      if (exists) continue;
      const prev = await db.leaveBalance.findUnique({ where: { employeeId_leaveTypeId_year: { employeeId: e.id, leaveTypeId: t.id, year: year - 1 } } });
      const carried = prev
        ? carryOver(avail({ entitled: +prev.entitled, carriedOver: +prev.carriedOver, adjusted: +prev.adjusted, used: +prev.used, pending: +prev.pending, converted: +prev.converted }), Number(t.carryOverCap))
        : 0;
      const grant = t.code === "BDAY" ? 1 : entitlement(Number(t.defaultDaysPerYear), hired, year, t.accrual, asOf);
      await db.leaveBalance.create({ data: { employeeId: e.id, leaveTypeId: t.id, year, entitled: grant, carriedOver: carried } });
      created++;
    }
  }
  await audit({ actorId, action: "CREATE", entity: "LeaveBalance", after: { openedYear: year, created } });
  return created;
}
