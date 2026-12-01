"use server";

import { revalidatePath } from "next/cache";

import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

import { reportFor } from "./registry";

export interface WeeklySub {
  userId: string;
  key: string;
  departmentId?: string;
}

const KEY = "reports.weekly";

async function subs(): Promise<WeeklySub[]> {
  const s = await db.setting.findUnique({ where: { key: KEY } });
  return Array.isArray(s?.value) ? (s.value as unknown as WeeklySub[]) : [];
}

/** Turn the Monday e-mail of a report (last week's figures, with the Excel file) on or off for me. */
export async function toggleWeeklyAction(reportKey: string, on: boolean, departmentId?: string): Promise<{ ok: boolean; error?: string; message?: string }> {
  const { user } = await requirePermission("reports.view");
  const def = reportFor(reportKey);
  if (!def || !user.permissions.has(def.permission)) return { ok: false, error: "Report not found." };
  const rest = (await subs()).filter((s) => !(s.userId === user.id && s.key === reportKey));
  const next = on ? [...rest, { userId: user.id, key: reportKey, ...(departmentId ? { departmentId } : {}) }] : rest;
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: next as never }, update: { value: next as never } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "ReportSubscription", entityId: reportKey, after: { on } });
  revalidatePath(`/reports/${reportKey}`);
  return { ok: true, message: on ? "You'll get this report by e-mail every Monday." : "Weekly e-mail turned off." };
}
