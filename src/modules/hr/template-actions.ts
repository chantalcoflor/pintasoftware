"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

import { DEFAULT_TEMPLATES } from "./documents";

/** Save a template override, or reset to the built-in text when `body` is null. */
export async function saveTemplateAction(
  key: string,
  body: string | null,
): Promise<{ ok: boolean; message?: string; error?: string }> {
  const { user } = await requirePermission("hr.manage");
  const def = DEFAULT_TEMPLATES[key];
  if (!def) return { ok: false, error: "Unknown template." };
  if (body === null) {
    await db.documentTemplate.deleteMany({ where: { key } });
  } else {
    const text = z.string().min(20, "The template is too short.").max(20_000).safeParse(body);
    if (!text.success) return { ok: false, error: text.error.issues[0]?.message };
    await db.documentTemplate.upsert({
      where: { key },
      create: { key, name: def.name, body: text.data },
      update: { body: text.data },
    });
  }
  await audit({
    actorId: user.id,
    action: "UPDATE",
    entity: "DocumentTemplate",
    entityId: key,
    after: { reset: body === null },
  });
  revalidatePath("/admin/hr/templates");
  return { ok: true, message: body === null ? "Reset to the default text." : "Template saved." };
}
