"use server";

import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

import { createEmployeeAction } from "./actions";
import { readSheet, validateRows, type PreviewRow } from "./import";
import type { NewEmployeeInput } from "./schemas";

export async function previewImportAction(
  formData: FormData,
): Promise<{ ok: boolean; error?: string; rows?: PreviewRow[] }> {
  await requirePermission("hr.manage");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0)
    return { ok: false, error: "Choose a CSV or Excel file." };
  if (file.size > 5 * 1024 * 1024) return { ok: false, error: "Files can be up to 5 MB." };
  if (!/\.(csv|xlsx)$/i.test(file.name)) return { ok: false, error: "Use a .csv or .xlsx file." };
  const raw = await readSheet(Buffer.from(await file.arrayBuffer()), file.name).catch(() => null);
  if (!raw) return { ok: false, error: "Couldn't read that file. Start from the template." };
  if (!raw.length) return { ok: false, error: "The file has no rows under the header." };
  if (raw.length > 500) return { ok: false, error: "Import up to 500 employees at a time." };
  const [departments, positions, emps, users] = await Promise.all([
    db.department.findMany({ select: { id: true, name: true, code: true } }),
    db.position.findMany({ select: { id: true, title: true, departmentId: true } }),
    db.employee.findMany({ select: { employeeNo: true } }),
    db.user.findMany({ select: { email: true } }),
  ]);
  const rows = validateRows(raw, {
    departments,
    positions,
    existingNos: new Set(emps.map((e) => e.employeeNo)),
    existingEmails: new Set(users.map((u) => u.email)),
  });
  return { ok: true, rows };
}

/** Creates each valid row with the same rules as the Add employee wizard. */
export async function commitImportAction(
  inputs: NewEmployeeInput[],
): Promise<{ ok: boolean; created: number; failed: Array<{ name: string; error: string }> }> {
  await requirePermission("hr.manage");
  let created = 0;
  const failed: Array<{ name: string; error: string }> = [];
  for (const input of inputs.slice(0, 500)) {
    const r = await createEmployeeAction(input);
    if (r.ok) created++;
    else
      failed.push({
        name: `${input.personal.lastName}, ${input.personal.firstName}`,
        error: r.error ?? "Failed",
      });
  }
  return { ok: failed.length === 0, created, failed };
}
