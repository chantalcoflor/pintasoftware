"use server";

import { revalidatePath } from "next/cache";

import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

/** Mark a role task (Activity type TASK) done or reopen it. */
export async function setTaskDoneAction(
  taskId: string,
  done: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const { user } = await requirePermission();
  const task = await db.activity.findUnique({ where: { id: taskId } });
  if (!task || task.type !== "TASK") return { ok: false, error: "Task not found." };
  if (task.roleKey && task.roleKey !== user.roleKey && task.ownerId !== user.id)
    return { ok: false, error: "Not your task." };
  await db.activity.update({ where: { id: taskId }, data: { doneAt: done ? new Date() : null } });
  await audit({
    actorId: user.id,
    action: "UPDATE",
    entity: "Activity",
    entityId: taskId,
    after: { done },
  });
  revalidatePath(user.homePath);
  return { ok: true };
}
