import "server-only";

import { audit } from "@/lib/audit";
import { sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { addDays, eachDay, manilaDateTime, manilaEndOfDay, manilaStartOfDay, toManilaYmd, type Ymd } from "@/lib/dates";
import { notify } from "@/lib/notify";
import { getSetting, holidaysBetween } from "@/modules/leave/service";
import { isoWeekday } from "@/modules/leave/rules";

import { computeTimesheet, type Punch } from "./compute";

const d = (ymd: Ymd) => new Date(`${ymd}T00:00:00Z`);
const hhmm = (s: string) => {
  const [h = 0, m = 0] = s.split(":").map(Number);
  return h * 60 + m;
};

export class TimekeepingError extends Error {}

const ACTIVE_STATUSES: Array<"PROBATIONARY" | "REGULAR" | "CONTRACTUAL" | "PROJECT_BASED"> = ["PROBATIONARY", "REGULAR", "CONTRACTUAL", "PROJECT_BASED"];
const ACTIVE = { deletedAt: null, status: { in: ACTIVE_STATUSES } };

/**
 * Build (or rebuild) one day's timesheets from punches, schedules, holidays, approved
 * OT/OB/schedule changes and approved leave. Locked timesheets are never touched.
 */
export async function generateTimesheets(date: Ymd, employeeIds?: string[]) {
  const holidays = await holidaysBetween(date, date);
  const holiday = holidays.size ? await db.holiday.findFirst({ where: { date: d(date) } }) : null;
  const employees = await db.employee.findMany({
    where: { ...ACTIVE, ...(employeeIds ? { id: { in: employeeIds } } : {}), dateHired: { lte: d(date) } },
    include: { schedule: true },
  });
  const from = manilaStartOfDay(date);
  const to = new Date(manilaEndOfDay(date).getTime() + 8 * 3_600_000); // night shifts end next morning
  let written = 0;
  for (const e of employees) {
    const existing = await db.timesheet.findUnique({ where: { employeeId_date: { employeeId: e.id, date: d(date) } } });
    if (existing?.lockedAt) continue;
    const [logs, ot, ob, sched, leave] = await Promise.all([
      db.attendanceLog.findMany({ where: { employeeId: e.id, timestamp: { gte: from, lte: to } }, orderBy: { timestamp: "asc" } }),
      db.overtimeRequest.findMany({ where: { employeeId: e.id, date: d(date), status: "APPROVED" } }),
      db.officialBusiness.findFirst({ where: { employeeId: e.id, date: d(date), status: "APPROVED" } }),
      db.scheduleChange.findFirst({ where: { employeeId: e.id, date: d(date), status: "APPROVED" }, orderBy: { updatedAt: "desc" } }),
      db.leaveRequest.findFirst({ where: { employeeId: e.id, status: "APPROVED", startDate: { lte: d(date) }, endDate: { gte: d(date) } }, include: { leaveType: true } }),
    ]);
    const restDays = e.schedule?.restDays?.length ? e.schedule.restDays : [7];
    const workday = sched ? !sched.makeRestDay : !restDays.includes(isoWeekday(date));
    const schedule = workday
      ? {
          start: hhmm(sched?.startTime ?? e.schedule?.startTime ?? "07:00"),
          end: hhmm(sched?.endTime ?? e.schedule?.endTime ?? "16:00"),
          breakMinutes: e.schedule?.breakMinutes ?? 60,
          graceMinutes: e.schedule?.graceMinutes ?? 10,
        }
      : null;
    const dayStart = from.getTime();
    // Punches after midnight belong to this day only if they close a shift that started today.
    const punches: Punch[] = logs
      .filter((l, i) => l.timestamp.getTime() < manilaEndOfDay(date).getTime() || (l.type === "OUT" && i > 0))
      .map((l) => ({ at: Math.round((l.timestamp.getTime() - dayStart) / 60_000), type: l.type }));
    const r = computeTimesheet({
      punches,
      schedule,
      isHoliday: Boolean(holiday),
      approvedOtMinutes: ot.reduce((s, x) => s + Math.round(Number(x.hours) * 60), 0),
      onLeave: Boolean(leave),
      onOfficialBusiness: Boolean(ob),
    });
    // Official business counts as a full scheduled day when there are no punches.
    const obCredit = ob && !punches.length && schedule ? schedule.end - schedule.start - schedule.breakMinutes : 0;
    const exceptions = [...r.exceptions];
    if (logs.some((l) => l.offlineQueued)) exceptions.push("Punch queued offline (device time)");
    const data = {
      firstIn: r.firstIn === null ? null : new Date(dayStart + r.firstIn * 60_000),
      lastOut: r.lastOut === null ? null : new Date(dayStart + r.lastOut * 60_000),
      hoursRegular: (r.regularMinutes + obCredit) / 60,
      hoursOT: r.otMinutes / 60,
      hoursNight: r.nightMinutes / 60,
      hoursLeave: leave ? (leave.leaveType.paid ? (leave.halfDay ? 4 : 8) : 0) : 0,
      minutesLate: r.lateMinutes,
      minutesUndertime: leave?.halfDay ? 0 : r.undertimeMinutes,
      isAbsent: r.isAbsent && !obCredit,
      isRestDay: r.isRestDay,
      onLeave: Boolean(leave),
      onOfficialBusiness: Boolean(ob),
      holidayId: holiday?.id ?? null,
      exceptions,
    };
    await db.timesheet.upsert({
      where: { employeeId_date: { employeeId: e.id, date: d(date) } },
      create: { employeeId: e.id, date: d(date), ...data },
      update: data,
    });
    written++;
  }
  return written;
}

/** Nightly job (23:00 Manila): today and yesterday (late corrections). */
export async function runTimesheetJob(today = toManilaYmd()) {
  const run = await db.jobRun.create({ data: { name: "timekeeping.timesheets" } });
  try {
    const n = (await generateTimesheets(addDays(today, -1))) + (await generateTimesheets(today));
    await db.jobRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: true, summary: `${n} timesheets` } });
    return n;
  } catch (err) {
    await db.jobRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: false, error: String(err).slice(0, 2000) } });
    throw err;
  }
}

/** Approve and lock all timesheets in a range (used before payroll). */
export async function approvePeriod(actorId: string, start: Ymd, end: Ymd) {
  for (const day of eachDay(start, end)) await generateTimesheets(day);
  const res = await db.timesheet.updateMany({
    where: { date: { gte: d(start), lte: d(end) }, lockedAt: null },
    data: { status: "APPROVED", approvedById: actorId, approvedAt: new Date(), lockedAt: new Date() },
  });
  await audit({ actorId, action: "APPROVE", entity: "Timesheet", after: { start, end, count: res.count } });
  return res.count;
}

// ── Kiosk ─────────────────────────────────────────────────────────────────────

export const kioskPinHash = (userOrEmployeeId: string, pin: string) => sha256(`${userOrEmployeeId}:${pin}`);

/** Punch from the plant tablet: employee no. + 4-digit PIN. */
export async function kioskPunch(deviceTokenHash: string, employeeNo: string, pin: string, photoUploadId: string | null) {
  const device = await db.kioskDevice.findUnique({ where: { tokenHash: deviceTokenHash } });
  if (!device || device.revokedAt) throw new TimekeepingError("This tablet isn't registered as a kiosk.");
  const emp = await db.employee.findUnique({ where: { employeeNo: employeeNo.trim() }, include: { user: true } });
  // Separated or deactivated people can't punch, even if they remember their PIN
  if (!emp?.user?.isActive || (emp.separationDate !== null && emp.separationDate < new Date(`${toManilaYmd()}T00:00:00Z`)) || !emp.user.kioskPinHash || emp.user.kioskPinHash !== kioskPinHash(emp.user.id, pin)) {
    throw new TimekeepingError("Wrong employee number or PIN.");
  }
  const last = await db.attendanceLog.findFirst({
    where: { employeeId: emp.id, timestamp: { gte: manilaStartOfDay(toManilaYmd()) } },
    orderBy: { timestamp: "desc" },
  });
  const type = last?.type === "IN" ? "OUT" : "IN";
  const log = await db.attendanceLog.create({
    data: { employeeId: emp.id, timestamp: new Date(), type, source: "KIOSK", siteName: device.name, photoUploadId, deviceRef: device.id },
  });
  await db.kioskDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
  await audit({ actorId: emp.user.id, action: "CREATE", entity: "AttendanceLog", entityId: log.id, after: { type, source: "KIOSK" } });
  return { name: `${emp.firstName} ${emp.lastName}`, type, at: log.timestamp };
}

// ── Requests ─────────────────────────────────────────────────────────────────

export type RequestKind = "OT" | "OB" | "SCHEDULE" | "PUNCH";

export async function decideRequest(actorId: string, kind: RequestKind, id: string, approve: boolean, note?: string) {
  const data = { status: approve ? ("APPROVED" as const) : ("REJECTED" as const), decidedById: actorId, decidedAt: new Date(), decisionNote: note ?? null };
  let employeeId: string;
  let date: Date;
  if (kind === "OT") ({ employeeId, date } = await db.overtimeRequest.update({ where: { id }, data }));
  else if (kind === "OB") ({ employeeId, date } = await db.officialBusiness.update({ where: { id }, data }));
  else if (kind === "SCHEDULE") ({ employeeId, date } = await db.scheduleChange.update({ where: { id }, data }));
  else {
    const p = await db.punchCorrection.update({ where: { id }, data });
    ({ employeeId, date } = p);
    if (approve) {
      const ymd = p.date.toISOString().slice(0, 10);
      await db.attendanceLog.upsert({
        where: { employeeId_timestamp_type: { employeeId, timestamp: manilaDateTime(ymd, p.time), type: p.type } },
        create: { employeeId, timestamp: manilaDateTime(ymd, p.time), type: p.type, source: "MANUAL", deviceRef: `correction:${p.id}` },
        update: {},
      });
    }
  }
  await audit({ actorId, action: approve ? "APPROVE" : "REJECT", entity: `TimeRequest:${kind}`, entityId: id, after: { note } });
  const ymd = date.toISOString().slice(0, 10);
  await generateTimesheets(ymd, [employeeId]);
  const user = await db.user.findUnique({ where: { employeeId } });
  if (user) {
    const label = { OT: "Overtime", OB: "Official business", SCHEDULE: "Schedule change", PUNCH: "Missed-punch correction" }[kind];
    await notify([user.id], { kind: "time.decided", title: `${label} ${approve ? "approved" : "not approved"}`, body: note, href: "/me/attendance" });
  }
}

/** HR users to notify about new time requests. */
export async function notifyTimeApprovers(title: string, body: string) {
  const twoStep = await getSetting("leave.supervisorApproval", false);
  const hr = await db.user.findMany({ where: { isActive: true, role: { permissions: { some: { permissionKey: "attendance.manage" } } } }, select: { id: true } });
  await notify(hr.map((u) => u.id), { kind: "time.request", title, body, href: twoStep ? "/admin/attendance?tab=requests" : "/admin/attendance?tab=requests" });
}

// ── Biometric import ─────────────────────────────────────────────────────────

export interface BiometricRow {
  employeeNo: string;
  timestamp: Date;
  type: "IN" | "OUT" | null;
}

/** Parse "YYYY-MM-DD HH:mm", "MM/DD/YYYY HH:mm" or ISO strings as Manila wall time. */
export function parseBiometricTime(raw: string): Date | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/.exec(s);
  if (m) return manilaDateTime(`${m[1]}-${m[2]}-${m[3]}`, `${m[4]}:${m[5]}`);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(s);
  if (m) {
    let h = Number(m[4]);
    if (m[6]) h = (h % 12) + (m[6].toUpperCase() === "PM" ? 12 : 0);
    return manilaDateTime(`${m[3]}-${m[1]!.padStart(2, "0")}-${m[2]!.padStart(2, "0")}`, `${h}:${m[5]}`);
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}

/** Insert punches; when the file has no IN/OUT column, alternate IN/OUT per person per day. */
export async function importBiometric(actorId: string, rows: BiometricRow[], batchRef: string) {
  const byEmpDay = new Map<string, BiometricRow[]>();
  for (const r of rows) {
    const key = `${r.employeeNo}|${toManilaYmd(r.timestamp)}`;
    byEmpDay.set(key, [...(byEmpDay.get(key) ?? []), r]);
  }
  const emps = new Map((await db.employee.findMany({ select: { id: true, employeeNo: true } })).map((e) => [e.employeeNo, e.id]));
  let inserted = 0;
  const unknown = new Set<string>();
  const days = new Set<string>();
  for (const [key, list] of byEmpDay) {
    const [no, day] = key.split("|") as [string, string];
    const employeeId = emps.get(no);
    if (!employeeId) {
      unknown.add(no);
      continue;
    }
    days.add(day);
    list.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
    for (const [i, r] of list.entries()) {
      const type = r.type ?? (i % 2 === 0 ? "IN" : "OUT");
      const res = await db.attendanceLog.createMany({
        data: [{ employeeId, timestamp: r.timestamp, type, source: "BIOMETRIC_IMPORT", deviceRef: batchRef }],
        skipDuplicates: true,
      });
      inserted += res.count;
    }
  }
  for (const day of days) await generateTimesheets(day);
  await audit({ actorId, action: "CREATE", entity: "AttendanceLog", after: { import: batchRef, inserted, unknown: [...unknown] } });
  return { inserted, unknown: [...unknown], days: days.size };
}
