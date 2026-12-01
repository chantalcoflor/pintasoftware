import "server-only";

import { randomInt } from "node:crypto";

import { zipSync, strToU8 } from "fflate";

import { audit } from "@/lib/audit";
import { hashPassword } from "@/lib/auth/password";
import { revokeAllSessions } from "@/lib/auth/session";
import { decryptOptional, encryptField, maskValue, randomToken } from "@/lib/crypto";
import { db } from "@/lib/db";
import { notify, usersWithRoles } from "@/lib/notify";
import { saveGenerated } from "@/lib/uploads";

export class ItError extends Error {}

const BUILT_IN = ["ADMIN", "ENGINEERING", "IT_ADMIN", "APPLICATOR"];

/** A readable temporary password: three words of letters + digits, shown once. */
export function temporaryPassword() {
  const alpha = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const pick = (n: number, set: string) => Array.from({ length: n }, () => set[randomInt(set.length)]).join("");
  return `Pinta-${pick(4, alpha)}-${pick(4, "23456789")}${pick(2, alpha)}!`;
}

// ── Users ───────────────────────────────────────────────────────────────────

export async function createUser(input: { email: string; username?: string | null; name: string; roleKey: string; employeeId?: string | null }, actorId: string) {
  const role = await db.role.findUnique({ where: { key: input.roleKey } });
  if (!role) throw new ItError("Pick a role.");
  if (input.employeeId && (await db.user.findFirst({ where: { employeeId: input.employeeId } }))) throw new ItError("That employee already has a login.");
  const clash = await db.user.findFirst({ where: { OR: [{ email: input.email.toLowerCase() }, ...(input.username ? [{ username: input.username }] : [])] } });
  if (clash) throw new ItError("That email or username is already used.");
  const temp = temporaryPassword();
  const user = await db.user.create({
    data: { email: input.email.toLowerCase(), username: input.username || input.email.toLowerCase().split("@")[0]!, name: input.name, roleKey: role.key, employeeId: input.employeeId || null, passwordHash: await hashPassword(temp), mustChangePassword: true },
  });
  await audit({ actorId, action: "CREATE", entity: "User", entityId: user.id, after: { email: user.email, roleKey: user.roleKey, employeeId: user.employeeId } });
  if (role.key === "ADMIN") await notifyAdmins(`${input.name} was given the Admin role`, actorId);
  return { user, temp };
}

async function notifyAdmins(title: string, actorId: string) {
  const admins = (await usersWithRoles(["ADMIN"])).filter((id) => id !== actorId);
  await notify(admins, { title, body: "Admins see payroll, HR and accounting. If you didn't expect this, tell IT.", href: "/admin", kind: "SECURITY" }).catch(() => 0);
}

/** Changing anyone to or from ADMIN needs the second confirmation (checked by the action) and tells every Admin. */
export async function changeRole(userId: string, roleKey: string, actorId: string) {
  const before = await db.user.findUniqueOrThrow({ where: { id: userId } });
  const role = await db.role.findUnique({ where: { key: roleKey } });
  if (!role) throw new ItError("Pick a role.");
  if (before.roleKey === roleKey) return;
  await db.user.update({ where: { id: userId }, data: { roleKey } });
  await revokeAllSessions(userId);
  await audit({ actorId, action: "UPDATE", entity: "User", entityId: userId, before: { roleKey: before.roleKey }, after: { roleKey } });
  if (before.roleKey === "ADMIN" || roleKey === "ADMIN") await notifyAdmins(`${before.name ?? before.email}: role changed from ${before.roleKey} to ${roleKey}`, actorId);
}

export async function setActive(userId: string, active: boolean, actorId: string) {
  if (userId === actorId && !active) throw new ItError("You can't deactivate your own account.");
  const before = await db.user.findUniqueOrThrow({ where: { id: userId } });
  await db.user.update({ where: { id: userId }, data: { isActive: active } });
  if (!active) await revokeAllSessions(userId);
  await audit({ actorId, action: "UPDATE", entity: "User", entityId: userId, before: { isActive: before.isActive }, after: { isActive: active } });
}

export async function unlock(userId: string, actorId: string) {
  await db.user.update({ where: { id: userId }, data: { failedLoginCount: 0, lockedUntil: null } });
  await audit({ actorId, action: "UPDATE", entity: "User", entityId: userId, after: { unlocked: true } });
}

/** New temporary password (shown once), must change at next sign-in, all sessions ended. */
export async function forceReset(userId: string, actorId: string) {
  const temp = temporaryPassword();
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(temp), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null } });
  await revokeAllSessions(userId);
  await audit({ actorId, action: "PASSWORD_RESET", entity: "User", entityId: userId, after: { by: "IT", sessionsRevoked: true } });
  return temp;
}

export async function endSessions(userId: string, actorId: string) {
  await revokeAllSessions(userId);
  await audit({ actorId, action: "UPDATE", entity: "User", entityId: userId, after: { sessionsRevoked: true } });
}

/** Roles that must use two-factor sign-in (setting security.require2faRoles). */
export async function setRequire2fa(roleKeys: string[], actorId: string) {
  const before = (await db.setting.findUnique({ where: { key: "security.require2faRoles" } }))?.value;
  await db.setting.upsert({ where: { key: "security.require2faRoles" }, create: { key: "security.require2faRoles", value: roleKeys }, update: { value: roleKeys } });
  await audit({ actorId, action: "UPDATE", entity: "Setting", entityId: "security.require2faRoles", before, after: roleKeys });
}

// ── Roles ───────────────────────────────────────────────────────────────────

export function permissionDiff(current: string[], next: string[]) {
  const a = new Set(current);
  const b = new Set(next);
  return { added: [...b].filter((k) => !a.has(k)).sort(), removed: [...a].filter((k) => !b.has(k)).sort() };
}

/** IT can't take its own console away, and Admin always keeps payroll/HR (salary stays with HR). */
export function guardRolePermissions(roleKey: string, next: string[]) {
  if (roleKey === "IT_ADMIN" && !next.includes("it.roles")) throw new ItError("IT_ADMIN must keep “Manage roles and permissions”.");
  if (roleKey === "IT_ADMIN" && (next.includes("hr.viewSalary") || next.includes("payroll.view"))) throw new ItError("IT never sees salaries: hr.viewSalary and payroll.view stay off for IT_ADMIN.");
  if (roleKey === "ADMIN" && !["hr.manage", "payroll.approve"].every((k) => next.includes(k))) throw new ItError("Admin must keep HR and payroll approval.");
}

export async function setRolePermissions(roleKey: string, next: string[], actorId: string) {
  const role = await db.role.findUniqueOrThrow({ where: { key: roleKey }, include: { permissions: true } });
  const known = new Set((await db.permission.findMany({ select: { key: true } })).map((p) => p.key));
  const clean = [...new Set(next)].filter((k) => known.has(k));
  guardRolePermissions(roleKey, clean);
  const diff = permissionDiff(role.permissions.map((p) => p.permissionKey), clean);
  await db.$transaction(async (tx) => {
    if (diff.removed.length) await tx.rolePermission.deleteMany({ where: { roleKey, permissionKey: { in: diff.removed } } });
    if (diff.added.length) await tx.rolePermission.createMany({ data: diff.added.map((permissionKey) => ({ roleKey, permissionKey })) });
    await audit({ actorId, action: "UPDATE", entity: "Role", entityId: roleKey, after: diff }, tx);
  });
  // Users of the role pick up the change at their next request (permissions load per session)
  return diff;
}

export async function cloneRole(fromKey: string, input: { key: string; label: string; homePath?: string | null }, actorId: string) {
  const key = input.key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  if (!/^[A-Z][A-Z0-9_]{2,30}$/.test(key)) throw new ItError("Role keys are 3–31 capital letters, digits or underscores.");
  if (await db.role.findUnique({ where: { key } })) throw new ItError("That role key exists.");
  const from = await db.role.findUniqueOrThrow({ where: { key: fromKey }, include: { permissions: true } });
  const role = await db.role.create({
    data: { key, label: input.label.trim(), description: `Cloned from ${from.label}`, homePath: input.homePath || from.homePath, isBuiltIn: false, permissions: { create: from.permissions.map((p) => ({ permissionKey: p.permissionKey })) } },
  });
  await audit({ actorId, action: "CREATE", entity: "Role", entityId: key, after: { clonedFrom: fromKey, permissions: from.permissions.length } });
  return role;
}

export async function deleteRole(key: string, actorId: string) {
  if (BUILT_IN.includes(key)) throw new ItError("Built-in roles can't be deleted.");
  if (await db.user.count({ where: { roleKey: key } })) throw new ItError("Move its users to another role first.");
  await db.role.delete({ where: { key } });
  await audit({ actorId, action: "DELETE", entity: "Role", entityId: key });
}

// ── Integration secrets ─────────────────────────────────────────────────────

/** Secrets IT may enter here; environment variables always win. */
export const SECRET_KEYS = [
  "WEBSITE_API_BASE",
  "WEBSITE_API_KEY",
  "WEBSITE_WEBHOOK_SECRET",
  "META_APP_SECRET",
  "WHATSAPP_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_VERIFY_TOKEN",
  "MESSENGER_PAGE_TOKEN",
  "VIBER_BOT_TOKEN",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "IMAP_USER",
  "IMAP_PASSWORD",
  "ANTHROPIC_API_KEY",
] as const;
export type SecretKey = (typeof SECRET_KEYS)[number];
const PLAIN = new Set<SecretKey>(["WEBSITE_API_BASE", "WHATSAPP_PHONE_NUMBER_ID", "SMTP_USER", "IMAP_USER"]);

/** Keys present in the real environment at boot (those are never overridden by stored secrets). */
const fromEnvAtBoot = new Set<string>(SECRET_KEYS.filter((k) => Boolean(process.env[k]?.trim())));

export async function storedSecrets() {
  const rows = await db.setting.findMany({ where: { key: { in: SECRET_KEYS.map((k) => `secret.${k}`) } } });
  return new Map(rows.map((r) => [r.key.slice(7) as SecretKey, decryptOptional(Buffer.from((r.value as { enc: string }).enc, "base64"))]));
}

/** Copy stored secrets into process.env (without overriding real env vars). Called at boot and after saving. */
export async function applyStoredSecrets() {
  const s = await storedSecrets();
  for (const k of SECRET_KEYS) {
    if (fromEnvAtBoot.has(k)) continue;
    const v = s.get(k);
    if (v) process.env[k] = v;
    else delete process.env[k];
  }
  const { resetEnvCache } = await import("@/lib/env");
  resetEnvCache();
}

export async function secretStatus() {
  const s = await storedSecrets();
  return SECRET_KEYS.map((k) => {
    const env = fromEnvAtBoot.has(k);
    const stored = s.get(k) ?? null;
    const value = env ? process.env[k]! : stored;
    return { key: k, source: env ? ("env" as const) : stored ? ("stored" as const) : ("missing" as const), display: value ? (PLAIN.has(k) ? value : maskValue(value)) : "" };
  });
}

export async function saveSecret(key: SecretKey, value: string | null, actorId: string) {
  if (fromEnvAtBoot.has(key)) throw new ItError(`${key} is set in the server environment, which always wins. Change it there.`);
  const settingKey = `secret.${key}`;
  if (value) {
    const enc = Buffer.from(encryptField(value)).toString("base64");
    await db.setting.upsert({ where: { key: settingKey }, create: { key: settingKey, value: { enc } }, update: { value: { enc } } });
  } else await db.setting.deleteMany({ where: { key: settingKey } });
  await audit({ actorId, action: "UPDATE", entity: "Secret", entityId: key, after: { set: Boolean(value) } });
  await applyStoredSecrets();
}

/** Rotate the website webhook secret; the new value is shown once to paste into the website's env. */
export async function rotateWebhookSecret(actorId: string) {
  const secret = randomToken(32);
  await saveSecret("WEBSITE_WEBHOOK_SECRET", secret, actorId);
  return secret;
}

// ── Data privacy (RA 10173) ─────────────────────────────────────────────────

const strip = (o: unknown) =>
  JSON.parse(
    JSON.stringify(o, (k, v: unknown) => {
      if (["passwordHash", "twoFactorSecret", "kioskPinHash", "tokenHash", "calendarFeedTokenHash", "portalTokenHash"].includes(k)) return undefined;
      if (v && typeof v === "object" && (v as { type?: string }).type === "Buffer") return "[encrypted]";
      if (v instanceof Uint8Array) return "[encrypted]";
      return v;
    }),
  );

/** Everything Pinta holds about one employee or customer, as a ZIP of JSON files. */
export async function exportSubject(subjectType: "Employee" | "Customer", subjectId: string, actorId: string, requestId: string) {
  const files: Record<string, Uint8Array> = {};
  const put = (name: string, data: unknown) => (files[name] = strToU8(JSON.stringify(strip(data), null, 2)));
  if (subjectType === "Employee") {
    const e = await db.employee.findUniqueOrThrow({ where: { id: subjectId }, include: { department: true, position: true, documents: true, history: true } });
    put("employee.json", e);
    put("leave.json", await db.leaveRequest.findMany({ where: { employeeId: subjectId } }));
    put("leave-balances.json", await db.leaveBalance.findMany({ where: { employeeId: subjectId } }));
    put("attendance.json", await db.attendanceLog.findMany({ where: { employeeId: subjectId }, take: 5000, orderBy: { createdAt: "desc" } }));
    put("timesheets.json", await db.timesheet.findMany({ where: { employeeId: subjectId }, take: 2000, orderBy: { date: "desc" } }));
    put("payslips.json", await db.payslip.findMany({ where: { employeeId: subjectId }, select: { id: true, runId: true, grossCentavos: true, totalDeductionsCentavos: true, netCentavos: true, lines: true, createdAt: true } }));
    put("loans.json", await db.loanLedgerEntry.findMany({ where: { employeeId: subjectId } }));
    put("user.json", await db.user.findFirst({ where: { employeeId: subjectId }, select: { email: true, username: true, name: true, roleKey: true, lastLoginAt: true, createdAt: true } }));
    put("messages-sent.json", await db.chatMessage.findMany({ where: { sender: { employeeId: subjectId }, deletedAt: null }, orderBy: { createdAt: "asc" }, take: 10_000, select: { createdAt: true, body: true, editedAt: true, chat: { select: { kind: true, name: true } } } }));
  } else {
    const c = await db.customer.findUniqueOrThrow({ where: { id: subjectId }, include: { contacts: true } });
    put("customer.json", c);
    put("leads.json", await db.lead.findMany({ where: { customerId: subjectId } }));
    put("conversations.json", await db.conversation.findMany({ where: { customerId: subjectId }, include: { messages: { where: { isInternalNote: false } } } }));
    put("orders.json", await db.websiteOrder.findMany({ where: { customerId: subjectId } }));
    put("quotations.json", await db.quotation.findMany({ where: { customerId: subjectId }, include: { lines: true } }));
    put("inspections.json", await db.siteInspection.findMany({ where: { customerId: subjectId } }));
    put("job-orders.json", await db.jobOrder.findMany({ where: { customerId: subjectId } }));
  }
  files["README.txt"] = strToU8(`Personal data export (RA 10173) for ${subjectType} ${subjectId}.\nGenerated by Pinta on ${new Date().toISOString()}.\nEncrypted government IDs and bank details are marked [encrypted]; HR provides them on request.\n`);
  const zip = zipSync(files);
  const name = `data-export-${subjectType.toLowerCase()}-${subjectId}.zip`;
  // An employee's export holds pay and 201 records, which IT never sees: it is stored under the
  // employee's folder with no owner, so only HR (hr.manage) and the employee can open it.
  const employee = subjectType === "Employee";
  const up = await saveGenerated(Buffer.from(zip), { name, mime: "application/zip", ownerId: employee ? null : actorId, folder: employee ? `privacy/${subjectId}` : "privacy/customers" });
  await db.dataSubjectRequest.update({ where: { id: requestId }, data: { status: "APPROVED", handledById: actorId, handledAt: new Date(), resultUploadId: up.id } });
  await audit({ actorId, action: "EXPORT", entity: subjectType, entityId: subjectId, after: { dataSubjectRequest: requestId } });
  if (employee) {
    const own = await db.user.findFirst({ where: { employeeId: subjectId, isActive: true }, select: { id: true } });
    const hr = (await usersWithRoles(["ADMIN"])).filter((id) => id !== actorId);
    const msg = { title: "Personal data export ready", body: "A copy of the employee's data (RA 10173 request) is ready. It holds pay records, so only HR and the employee can open it.", href: `/api/files/${up.id}?download`, kind: "SECURITY" };
    await notify([...new Set([...(own ? [own.id] : []), ...hr])], msg).catch(() => 0);
  }
  return { id: up.id, itCanOpen: !employee };
}

/** Customers only: replace personal details, keep the business records (orders, invoices). */
export async function anonymizeCustomer(customerId: string, actorId: string, requestId: string) {
  const c = await db.customer.findUniqueOrThrow({ where: { id: customerId } });
  const label = `Anonymized customer ${customerId.slice(-6)}`;
  await db.$transaction(async (tx) => {
    await tx.customer.update({ where: { id: customerId }, data: { name: label, company: null, tin: null, emails: [], phones: [], address: null, whatsappId: null, messengerPsid: null, viberUserId: null, notes: null, tags: ["anonymized"] } });
    await tx.lead.updateMany({ where: { customerId }, data: { name: label, email: null, phone: null, company: null, message: null, projectAddress: null, raw: undefined } });
    await tx.message.updateMany({ where: { conversation: { customerId }, isInternalNote: false, direction: "IN" }, data: { body: "[removed]", attachments: undefined } });
    await tx.contact.deleteMany({ where: { customerId } });
    await tx.dataSubjectRequest.update({ where: { id: requestId }, data: { status: "APPROVED", handledById: actorId, handledAt: new Date() } });
    await audit({ actorId, action: "UPDATE", entity: "Customer", entityId: customerId, before: { name: c.name }, after: { anonymized: true } }, tx);
  });
}

export { maskValue };
