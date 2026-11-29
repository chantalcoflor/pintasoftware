"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/permissions";
import { randomToken, sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { isYmd, toManilaYmd } from "@/lib/dates";
import { saveUpload, UploadError } from "@/lib/uploads";

import {
  approvePeriod,
  decideRequest,
  generateTimesheets,
  importBiometric,
  kioskPinHash,
  kioskPunch,
  notifyTimeApprovers,
  parseBiometricTime,
  TimekeepingError,
  type BiometricRow,
  type RequestKind,
} from "./service";

export interface Result<T = undefined> {
  ok: boolean;
  error?: string;
  message?: string;
  data?: T;
}

const ymd = z.string().refine(isYmd, "Pick a valid date.");
const time = z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM.");
const KIOSK_COOKIE = "pinta_kiosk";

// ── Punch (web / phone) ──────────────────────────────────────────────────────

const punchSchema = z.object({
  type: z.enum(["IN", "OUT"]),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  accuracyM: z.number().min(0).max(100_000).optional(),
  /** Set when the punch was queued offline; the device time is kept and flagged. */
  deviceTime: z.iso.datetime().optional(),
});

export async function punchAction(input: z.input<typeof punchSchema>) {
  const { user } = await requirePermission("me.attendance");
  if (!user.employeeId) return { ok: false as const, error: "Your account isn't linked to an employee record." };
  const data = punchSchema.parse(input);
  const now = new Date();
  // Offline punches keep the device time but can't be in the future or older than 3 days.
  let at = now;
  if (data.deviceTime) {
    const t = new Date(data.deviceTime);
    if (t.getTime() > now.getTime() + 5 * 60_000 || now.getTime() - t.getTime() > 3 * 86_400_000) {
      return { ok: false as const, error: "That queued punch is too old or in the future; file a missed-punch correction." };
    }
    at = t;
  }
  const job = await db.jobAssignment.findFirst({
    where: { employeeId: user.employeeId, jobOrder: { status: "ONGOING" } },
    select: { jobOrder: { select: { id: true, title: true } } },
  });
  const log = await db.attendanceLog.create({
    data: {
      employeeId: user.employeeId,
      timestamp: at,
      type: data.type,
      source: data.deviceTime ? "MOBILE" : "WEB",
      offlineQueued: Boolean(data.deviceTime),
      lat: data.lat,
      lng: data.lng,
      accuracyM: data.accuracyM,
      jobOrderId: job?.jobOrder.id,
      siteName: job ? job.jobOrder.title : "Naic plant",
    },
  });
  await audit({ actorId: user.id, action: "CREATE", entity: "AttendanceLog", entityId: log.id, after: { type: log.type, offline: log.offlineQueued } });
  revalidatePath("/me");
  revalidatePath("/me/attendance");
  return { ok: true as const, at: at.toISOString(), type: data.type, site: log.siteName };
}

// ── Self-service requests ────────────────────────────────────────────────────

const reqSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("OT"), date: ymd, startTime: time, endTime: time, reason: z.string().trim().min(3, "Give a reason.").max(500) }),
  z.object({ kind: z.literal("OB"), date: ymd, location: z.string().trim().min(2, "Where?").max(200), purpose: z.string().trim().min(3, "What for?").max(500), startTime: time.optional(), endTime: time.optional() }),
  z.object({ kind: z.literal("SCHEDULE"), date: ymd, startTime: time, endTime: time, makeRestDay: z.boolean().default(false), reason: z.string().trim().min(3, "Give a reason.").max(500) }),
  z.object({ kind: z.literal("PUNCH"), date: ymd, type: z.enum(["IN", "OUT"]), time, reason: z.string().trim().min(3, "Give a reason.").max(500) }),
]);

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

export async function fileTimeRequestAction(input: z.input<typeof reqSchema>): Promise<Result> {
  const { user } = await requirePermission("me.attendance");
  if (!user.employeeId) return { ok: false, error: "Your account isn't linked to an employee record." };
  const parsed = reqSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };
  const v = parsed.data;
  const employeeId = user.employeeId;
  const date = new Date(`${v.date}T00:00:00Z`);
  let id: string;
  let label: string;
  if (v.kind === "OT") {
    let mins = minutes(v.endTime) - minutes(v.startTime);
    if (mins <= 0) mins += 1440; // past midnight
    if (mins > 12 * 60) return { ok: false, error: "Overtime can't be more than 12 hours." };
    id = (await db.overtimeRequest.create({ data: { employeeId, date, startTime: v.startTime, endTime: v.endTime, hours: Math.round((mins / 60) * 100) / 100, reason: v.reason } })).id;
    label = `Overtime ${v.startTime}–${v.endTime}`;
  } else if (v.kind === "OB") {
    id = (await db.officialBusiness.create({ data: { employeeId, date, location: v.location, purpose: v.purpose, startTime: v.startTime, endTime: v.endTime } })).id;
    label = `Official business at ${v.location}`;
  } else if (v.kind === "SCHEDULE") {
    id = (await db.scheduleChange.create({ data: { employeeId, date, startTime: v.startTime, endTime: v.endTime, makeRestDay: v.makeRestDay, reason: v.reason } })).id;
    label = "Schedule change";
  } else {
    id = (await db.punchCorrection.create({ data: { employeeId, date, type: v.type, time: v.time, reason: v.reason } })).id;
    label = `Missed time-${v.type === "IN" ? "in" : "out"} at ${v.time}`;
  }
  await audit({ actorId: user.id, action: "CREATE", entity: `TimeRequest:${v.kind}`, entityId: id, after: v });
  await notifyTimeApprovers(`${label}: ${user.name}`, `For ${v.date}`);
  revalidatePath("/me/attendance");
  return { ok: true, message: "Request sent for approval." };
}

export async function decideTimeRequestAction(kind: RequestKind, id: string, approve: boolean, note?: string): Promise<Result> {
  const { user } = await requirePermission("attendance.manage");
  if (!approve && !note?.trim()) return { ok: false, error: "Add a short note when rejecting." };
  await decideRequest(user.id, kind, z.string().min(1).parse(id), approve, note);
  revalidatePath("/admin/attendance");
  return { ok: true, message: approve ? "Approved." : "Rejected." };
}

// ── HR: timesheets ───────────────────────────────────────────────────────────

export async function regenerateTimesheetsAction(date: string): Promise<Result> {
  const { user } = await requirePermission("attendance.manage");
  const d = ymd.parse(date);
  const n = await generateTimesheets(d);
  await audit({ actorId: user.id, action: "UPDATE", entity: "Timesheet", after: { regenerated: d, count: n } });
  revalidatePath("/admin/attendance");
  return { ok: true, message: `${n} timesheet(s) rebuilt for ${d}.` };
}

export async function approvePeriodAction(start: string, end: string): Promise<Result> {
  const { user } = await requirePermission("attendance.manage");
  const s = ymd.parse(start);
  const e = ymd.parse(end);
  if (e < s) return { ok: false, error: "The period end is before the start." };
  const n = await approvePeriod(user.id, s, e);
  revalidatePath("/admin/attendance");
  return { ok: true, message: `${n} timesheet(s) approved and locked for payroll.` };
}

// ── HR: biometric import ─────────────────────────────────────────────────────

export async function importBiometricAction(formData: FormData): Promise<Result<{ inserted: number; unknown: string[]; days: number }>> {
  const { user } = await requirePermission("attendance.manage");
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Choose the CSV exported from the biometric device." };
  if (file.size > 5 * 1024 * 1024) return { ok: false, error: "Files can be up to 5 MB." };
  const colNo = String(formData.get("colEmployeeNo") ?? "").trim();
  const colTime = String(formData.get("colTimestamp") ?? "").trim();
  const colType = String(formData.get("colType") ?? "").trim();
  if (!colNo || !colTime) return { ok: false, error: "Map the employee number and time columns." };
  const lines = (await file.text()).replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  const split = (l: string) => l.split(/[,\t;]/).map((c) => c.trim().replace(/^"|"$/g, ""));
  const header = split(lines[0] ?? "");
  const iNo = header.findIndex((h) => h.toLowerCase() === colNo.toLowerCase());
  const iTime = header.findIndex((h) => h.toLowerCase() === colTime.toLowerCase());
  const iType = colType ? header.findIndex((h) => h.toLowerCase() === colType.toLowerCase()) : -1;
  if (iNo < 0 || iTime < 0) return { ok: false, error: `Columns not found. The file has: ${header.join(", ")}` };
  const rows: BiometricRow[] = [];
  const bad: number[] = [];
  lines.slice(1).forEach((l, i) => {
    const c = split(l);
    const ts = parseBiometricTime(c[iTime] ?? "");
    const no = (c[iNo] ?? "").replace(/^(\d{4})0(\d{2})$/, "$1$2");
    if (!ts || !no) return bad.push(i + 2);
    const rawType = iType >= 0 ? (c[iType] ?? "").toUpperCase() : "";
    rows.push({ employeeNo: no, timestamp: ts, type: /OUT|^1$|C\/OUT/.test(rawType) ? "OUT" : /IN|^0$|C\/IN/.test(rawType) ? "IN" : null });
  });
  if (!rows.length) return { ok: false, error: "No readable rows." };
  // Remember the mapping for next time.
  await db.biometricMapping.upsert({
    where: { name: "default" },
    create: { name: "default", mapping: { employeeNo: colNo, timestamp: colTime, type: colType || null } },
    update: { mapping: { employeeNo: colNo, timestamp: colTime, type: colType || null } },
  });
  const res = await importBiometric(user.id, rows, `import:${file.name}:${Date.now()}`);
  revalidatePath("/admin/attendance");
  return {
    ok: true,
    message: `${res.inserted} punch(es) imported across ${res.days} day(s).${bad.length ? ` ${bad.length} unreadable row(s) skipped.` : ""}${res.unknown.length ? ` Unknown employee no.: ${res.unknown.join(", ")}.` : ""}`,
    data: res,
  };
}

// ── Kiosk ────────────────────────────────────────────────────────────────────

/** Registers THIS browser as a kiosk (plant gate tablet). */
export async function registerKioskAction(name: string): Promise<Result> {
  const { user } = await requirePermission(["attendance.manage", "it.settings"]);
  const token = randomToken(32);
  const device = await db.kioskDevice.create({ data: { name: name.trim() || "Plant gate", tokenHash: sha256(token) } });
  (await cookies()).set(KIOSK_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 86400 });
  await audit({ actorId: user.id, action: "CREATE", entity: "KioskDevice", entityId: device.id, after: { name: device.name } });
  return { ok: true, message: `This device is now the “${device.name}” kiosk. Open /kiosk.` };
}

export async function revokeKioskAction(deviceId: string): Promise<Result> {
  const { user } = await requirePermission(["attendance.manage", "it.settings"]);
  await db.kioskDevice.update({ where: { id: deviceId }, data: { revokedAt: new Date() } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "KioskDevice", entityId: deviceId, after: { revoked: true } });
  revalidatePath("/admin/attendance");
  return { ok: true, message: "Kiosk revoked." };
}

/** Employee sets their own 4-digit kiosk PIN. */
export async function setKioskPinAction(pin: string): Promise<Result> {
  const { user } = await requirePermission("me.attendance");
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: "The PIN is 4 digits." };
  if (/^(\d)\1{3}$|^1234$|^0000$/.test(pin)) return { ok: false, error: "Pick a less obvious PIN." };
  await db.user.update({ where: { id: user.id }, data: { kioskPinHash: kioskPinHash(user.id, pin) } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "User", entityId: user.id, after: { kioskPin: "set" } });
  return { ok: true, message: "Kiosk PIN saved." };
}

/** Called from /kiosk (no user session; the device cookie authorizes it). */
export async function kioskPunchAction(formData: FormData): Promise<Result<{ name: string; type: string; at: string }>> {
  const token = (await cookies()).get(KIOSK_COOKIE)?.value;
  if (!token) return { ok: false, error: "This tablet isn't registered as a kiosk." };
  const employeeNo = String(formData.get("employeeNo") ?? "");
  const pin = String(formData.get("pin") ?? "");
  let photoUploadId: string | null = null;
  try {
    const photo = formData.get("photo");
    if (photo instanceof File && photo.size) photoUploadId = (await saveUpload(photo, { ownerId: null, folder: "kiosk" })).id;
    const r = await kioskPunch(sha256(token), employeeNo, pin, photoUploadId);
    return { ok: true, message: `${r.type === "IN" ? "Time in" : "Time out"}: ${r.name}`, data: { ...r, at: r.at.toISOString() } };
  } catch (e) {
    if (e instanceof TimekeepingError || e instanceof UploadError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function todayYmd(): Promise<string> {
  return toManilaYmd();
}
