"use server";

import { revalidatePath } from "next/cache";

import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

import { bellData, EMAIL_PREFERENCE_KINDS, type BellData } from "./queries";

export async function refreshBell(): Promise<BellData> {
  const { user } = await requirePermission();
  return bellData(user.id);
}

/** Marks one notification read and returns where to go. */
export async function openNotification(id: string): Promise<string | null> {
  const { user } = await requirePermission();
  const n = await db.notification.findFirst({ where: { id, userId: user.id } });
  if (!n) return null;
  if (!n.readAt) await db.notification.update({ where: { id }, data: { readAt: new Date() } });
  revalidatePath("/notifications");
  return n.href;
}

export async function markNotificationRead(id: string): Promise<void> {
  const { user } = await requirePermission();
  await db.notification.updateMany({
    where: { id, userId: user.id, readAt: null },
    data: { readAt: new Date() },
  });
  revalidatePath("/notifications");
  revalidatePath("/", "layout");
}

export async function markAllNotificationsRead(): Promise<void> {
  const { user } = await requirePermission();
  await db.notification.updateMany({
    where: { userId: user.id, readAt: null },
    data: { readAt: new Date() },
  });
  revalidatePath("/notifications");
  revalidatePath("/", "layout");
}

export async function saveEmailPreferences(
  _prev: { ok?: boolean },
  formData: FormData,
): Promise<{ ok?: boolean }> {
  const { user } = await requirePermission();
  const prefs: Record<string, boolean> = {};
  for (const { kind } of EMAIL_PREFERENCE_KINDS) prefs[kind] = formData.get(kind) === "on";
  await db.user.update({ where: { id: user.id }, data: { emailPreferences: prefs } });
  revalidatePath("/notifications");
  return { ok: true };
}
