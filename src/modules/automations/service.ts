import "server-only";

import { db } from "@/lib/db";

import { DEFAULT_RULES } from "./defaults";

/** Create any default rule that doesn't exist yet (never overwrites edits). */
export async function ensureDefaultRules() {
  const existing = new Set((await db.automationRule.findMany({ where: { key: { not: null } }, select: { key: true } })).map((r) => r.key));
  for (const r of DEFAULT_RULES) {
    if (existing.has(r.key)) continue;
    await db.automationRule.create({ data: { key: r.key, name: r.name, event: r.event, delayMinutes: r.delayMinutes, conditions: r.conditions as never, actions: r.actions as never } }).catch(() => undefined);
  }
}
