"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requirePermission } from "@/lib/auth/permissions";

import { decideLeave } from "./approval";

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
