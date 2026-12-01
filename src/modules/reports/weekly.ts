import "server-only";

import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";

import type { WeeklySub } from "./actions";
import { reportFor } from "./registry";
import { lastWeek, reportXlsx } from "./run";

/** Monday job: e-mail each subscriber last week's report with the Excel file, if they still may see it. */
export async function sendWeeklyReports() {
  const s = await db.setting.findUnique({ where: { key: "reports.weekly" } });
  const subs = Array.isArray(s?.value) ? (s.value as unknown as WeeklySub[]) : [];
  const range = lastWeek();
  let sent = 0;
  for (const sub of subs) {
    const def = reportFor(sub.key);
    if (!def) continue;
    const user = await db.user.findUnique({ where: { id: sub.userId }, select: { email: true, isActive: true, role: { select: { permissions: { select: { permissionKey: true } } } } } });
    const perms = new Set(user?.role.permissions.map((p) => p.permissionKey));
    if (!user?.isActive || !perms.has("reports.view") || !perms.has(def.permission)) continue;
    const f = { ...range, departmentId: sub.departmentId };
    const r = await def.run(f);
    const file = await reportXlsx(def, f, r);
    await sendMail({
      to: user.email,
      subject: `${def.title}, ${f.from} to ${f.to}`,
      text: `${def.description}\n${r.note ?? ""}\n\n${r.rows.length} row(s); the Excel file is attached.\nOpen it in Pinta: ${process.env.APP_URL ?? ""}/reports/${def.key}?from=${f.from}&to=${f.to}`,
      attachments: [{ filename: `Pinta ${def.title} ${f.from} to ${f.to}.xlsx`, content: file, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }],
    });
    sent++;
  }
  return { subscriptions: subs.length, sent };
}
