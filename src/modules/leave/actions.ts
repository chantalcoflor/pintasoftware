"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { saveUpload, UploadError } from "@/lib/uploads";

import { decideLeave } from "./approval";
import { adjustBalance, cancelLeave, fileLeave, LeaveError, openLeaveYear, previewLeave, supervisorApprove } from "./service";

export interface ActionResult {
  ok: boolean;
  message?: string;
  error?: string;
}

const idSchema = z.string().min(1).max(40);

export async function approveLeaveAction(leaveId: string): Promise<ActionResult> {
  const { user } = await requirePermission("leave.approve");
  try {
    await decideLeave(idSchema.parse(leaveId), "APPROVED", user.id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't approve the leave." };
  }
  revalidatePath("/admin");
  revalidatePath("/calendar");
  return { ok: true, message: "Leave approved." };
}

export async function denyLeaveAction(leaveId: string, note: string): Promise<ActionResult> {
  const { user } = await requirePermission("leave.approve");
  const parsed = z
    .string()
    .trim()
    .min(3, "Add a short note for the employee.")
    .max(500)
    .safeParse(note);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };
  try {
    await decideLeave(idSchema.parse(leaveId), "REJECTED", user.id, parsed.data);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't deny the leave." };
  }
  revalidatePath("/admin");
  return { ok: true, message: "Leave denied. The employee was notified." };
}

export async function bulkApproveLeaveAction(ids: string[]): Promise<ActionResult> {
  const { user } = await requirePermission("leave.approve");
  const list = z.array(idSchema).max(100).parse(ids);
  let done = 0;
  for (const id of list) {
    try {
      await decideLeave(id, "APPROVED", user.id);
      done++;
    } catch {
      /* already decided — skip */
    }
  }
  revalidatePath("/admin");
  revalidatePath("/calendar");
  return { ok: true, message: `${done} leave request${done === 1 ? "" : "s"} approved.` };
}

export async function getLeaveContextAction(leaveId: string) {
  await requirePermission("leave.approve");
  const { getLeaveContext } = await import("@/modules/dashboard/queries");
  return getLeaveContext(idSchema.parse(leaveId));
}

// ── Stage 6: filing, cancelling, supervisor step, balances ───────────────────

const fileSchema = z.object({
  leaveTypeId: z.string().min(1, "Choose a leave type."),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the first day."),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the last day."),
  halfDay: z.enum(["AM", "PM"]).nullable().optional(),
  reason: z.string().trim().max(1000).optional(),
});

export async function previewLeaveAction(input: z.input<typeof fileSchema>) {
  const { user } = await requirePermission("me.leave");
  if (!user.employeeId) return { ok: false as const, error: "Your account isn't linked to an employee record." };
  const v = fileSchema.safeParse(input);
  if (!v.success || v.data.end < v.data.start) return { ok: false as const, error: "Pick valid dates." };
  try {
    const p = await previewLeave({ employeeId: user.employeeId, leaveTypeId: v.data.leaveTypeId, start: v.data.start, end: v.data.end, halfDay: v.data.halfDay ?? null });
    return { ok: true as const, days: p.days, balanceBefore: p.balanceBefore, balanceAfter: p.balanceAfter, excluded: p.excluded, unlimited: p.type.unlimited, needsAttachmentAfter: p.type.requiresAttachmentAfterDays };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "Couldn't check those dates." };
  }
}

export async function fileLeaveAction(formData: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("me.leave");
  if (!user.employeeId) return { ok: false, error: "Your account isn't linked to an employee record." };
  const v = fileSchema.safeParse({
    leaveTypeId: formData.get("leaveTypeId"),
    start: formData.get("start"),
    end: formData.get("end") || formData.get("start"),
    halfDay: formData.get("halfDay") || null,
    reason: formData.get("reason") || undefined,
  });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message };
  let attachmentUploadId: string | null = null;
  const file = formData.get("attachment");
  try {
    if (file instanceof File && file.size > 0) {
      attachmentUploadId = (await saveUpload(file, { ownerId: user.id, folder: `leave/${user.employeeId}` })).id;
    }
    await fileLeave(user.id, {
      employeeId: user.employeeId,
      leaveTypeId: v.data.leaveTypeId,
      start: v.data.start,
      end: v.data.end,
      halfDay: v.data.halfDay ?? null,
      reason: v.data.reason ?? null,
      attachmentUploadId,
    });
  } catch (e) {
    if (e instanceof LeaveError || e instanceof UploadError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/me/leave");
  revalidatePath("/admin");
  return { ok: true, message: "Leave filed. You'll be notified when it's decided." };
}

export async function cancelLeaveAction(leaveId: string): Promise<ActionResult> {
  const { user } = await requirePermission(["me.leave", "leave.approve"]);
  const l = await db.leaveRequest.findUnique({ where: { id: idSchema.parse(leaveId) }, select: { employeeId: true } });
  const asHr = user.permissions.has("leave.approve");
  if (!l || (!asHr && l.employeeId !== user.employeeId)) return { ok: false, error: "Leave request not found." };
  try {
    await cancelLeave(user.id, leaveId, asHr);
  } catch (e) {
    if (e instanceof LeaveError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/me/leave");
  revalidatePath("/admin/leave");
  revalidatePath("/calendar");
  return { ok: true, message: "Leave cancelled and the balance restored." };
}

export async function supervisorApproveAction(leaveId: string): Promise<ActionResult> {
  const { user } = await requirePermission("leave.approveCrew");
  if (!user.employeeId) return { ok: false, error: "Your account isn't linked to an employee record." };
  try {
    await supervisorApprove(user.id, user.employeeId, idSchema.parse(leaveId));
  } catch (e) {
    if (e instanceof LeaveError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/me/approvals");
  return { ok: true, message: "Approved and sent to HR." };
}

export async function adjustBalanceAction(balanceId: string, delta: number, reason: string): Promise<ActionResult> {
  const { user } = await requirePermission("leave.approve");
  try {
    await adjustBalance(user.id, idSchema.parse(balanceId), delta, reason);
  } catch (e) {
    if (e instanceof LeaveError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/admin/leave");
  return { ok: true, message: "Balance adjusted." };
}

export async function openLeaveYearAction(year: number): Promise<ActionResult> {
  const { user } = await requirePermission("leave.approve");
  const y = z.number().int().min(2024).max(2100).parse(year);
  const n = await openLeaveYear(user.id, y);
  revalidatePath("/admin/leave");
  return { ok: true, message: n ? `Opened ${y}: ${n} balance(s) created.` : `${y} was already open; nothing to add.` };
}
