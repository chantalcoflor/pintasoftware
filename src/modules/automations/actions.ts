"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

import { ACTION_TYPES, eventDef, OPS } from "./catalog";
import { dailyScan, runDue } from "./engine";

export interface AutoResult {
  ok: boolean;
  error?: string;
  message?: string;
  id?: string;
}

const ruleSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(3, "Name the rule.").max(160),
  event: z.string().refine((e) => Boolean(eventDef(e)), "Pick what starts the rule."),
  delayMinutes: z.coerce.number().int().min(0).max(60 * 24 * 365),
  isActive: z.boolean().default(true),
  conditions: z.array(z.object({ field: z.string().min(1), op: z.enum(OPS), value: z.string().max(200) })).max(10),
  actions: z
    .array(
      z.object({
        type: z.enum(ACTION_TYPES),
        to: z.string().max(80).optional(),
        title: z.string().max(200).optional(),
        body: z.string().max(2000).optional(),
        template: z.string().max(100).optional(),
        language: z.string().max(10).optional(),
        dueInDays: z.coerce.number().int().min(0).max(365).optional(),
        userId: z.string().max(40).optional(),
      }),
    )
    .min(1, "Add at least one action.")
    .max(8),
});

export async function saveRuleAction(input: unknown): Promise<AutoResult> {
  const { user } = await requirePermission("automations.manage");
  const v = ruleSchema.safeParse(input);
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Check the rule." };
  const { id, ...data } = v.data;
  const fields = new Set(eventDef(data.event)!.fields.map((f) => f.key));
  if (data.conditions.some((c) => !fields.has(c.field))) return { ok: false, error: "A condition uses a field this event doesn't have." };
  if (data.actions.some((a) => (a.type === "message_customer" || a.type === "whatsapp_template") && !eventDef(data.event)!.hasCustomer)) return { ok: false, error: "This event has no customer to message." };
  const before = id ? await db.automationRule.findUnique({ where: { id } }) : null;
  const rule = id
    ? await db.automationRule.update({ where: { id }, data: { ...data, conditions: data.conditions as never, actions: data.actions as never } })
    : await db.automationRule.create({ data: { ...data, conditions: data.conditions as never, actions: data.actions as never } });
  await audit({ actorId: user.id, action: id ? "UPDATE" : "CREATE", entity: "AutomationRule", entityId: rule.id, before, after: rule });
  revalidatePath("/automations");
  return { ok: true, message: id ? "Rule saved." : "Rule created.", id: rule.id };
}

export async function toggleRuleAction(id: string, isActive: boolean): Promise<AutoResult> {
  const { user } = await requirePermission("automations.manage");
  await db.automationRule.update({ where: { id }, data: { isActive } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "AutomationRule", entityId: id, after: { isActive } });
  revalidatePath("/automations");
  return { ok: true, message: isActive ? "Rule turned on." : "Rule turned off." };
}

export async function deleteRuleAction(id: string): Promise<AutoResult> {
  const { user } = await requirePermission("automations.manage");
  const r = await db.automationRule.delete({ where: { id } });
  await audit({ actorId: user.id, action: "DELETE", entity: "AutomationRule", entityId: id, before: r });
  revalidatePath("/automations");
  return { ok: true, message: "Rule deleted." };
}

/** Run the morning scan and anything due now (the crons do this on their own). */
export async function runNowAction(): Promise<AutoResult> {
  const { user } = await requirePermission("automations.manage");
  const scanned = await dailyScan();
  const ran = await runDue(100);
  await audit({ actorId: user.id, action: "UPDATE", entity: "AutomationRule", entityId: "run-now", after: { scanned, ran } });
  revalidatePath("/automations");
  return { ok: true, message: `Checked: ${scanned} new firing(s), ${ran} due run(s) done.` };
}
