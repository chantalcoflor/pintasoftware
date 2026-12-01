"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { isWebsiteApiConfigured, websiteFetch } from "@/lib/integrations/website/client";
import { sendMail } from "@/lib/email";

import {
  ItError,
  SECRET_KEYS,
  anonymizeCustomer,
  changeRole,
  cloneRole,
  createUser,
  deleteRole,
  endSessions,
  exportSubject,
  forceReset,
  rotateWebhookSecret,
  saveSecret,
  setActive,
  setRequire2fa,
  setRolePermissions,
  unlock,
  type SecretKey,
} from "./service";

export interface ActionResult {
  ok: boolean;
  message?: string;
  error?: string;
  /** Shown once (temporary password, new secret) */
  secret?: string;
  id?: string;
}

const id = z.string().min(1).max(40);

async function wrap(fn: () => Promise<ActionResult>, fallback: string, paths: string[]): Promise<ActionResult> {
  try {
    const r = await fn();
    for (const p of paths) revalidatePath(p);
    return r;
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? fallback };
    if (e instanceof ItError || e instanceof AuthError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: fallback };
  }
}

// ── Users ───────────────────────────────────────────────────────────────────

const newUser = z.object({
  email: z.email("Enter a valid email.").max(160),
  username: z.string().trim().max(40).regex(/^[a-z0-9._-]*$/i, "Letters, numbers, dots, dashes only.").optional(),
  name: z.string().trim().min(2, "Enter the name.").max(120),
  roleKey: z.string().min(2).max(40),
  employeeId: z.string().max(40).optional(),
  confirmAdmin: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
});

export async function createUserAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("it.users");
  return wrap(
    async () => {
      const v = newUser.parse(Object.fromEntries(fd));
      if (v.roleKey === "ADMIN" && !v.confirmAdmin) throw new ItError("Tick the confirmation: Admins see payroll, HR and accounting.");
      const r = await createUser({ email: v.email, username: v.username || null, name: v.name, roleKey: v.roleKey, employeeId: v.employeeId || null }, user.id);
      return { ok: true, message: `Login created for ${r.user.name}.`, secret: r.temp, id: r.user.id };
    },
    "Couldn't create the login.",
    ["/it/users"],
  );
}

export async function changeRoleAction(userId: string, roleKey: string, confirmed: boolean): Promise<ActionResult> {
  const { user } = await requirePermission("it.users");
  return wrap(
    async () => {
      const target = await db.user.findUniqueOrThrow({ where: { id: id.parse(userId) } });
      if ((target.roleKey === "ADMIN" || roleKey === "ADMIN") && !confirmed) throw new ItError("Changing a role to or from Admin needs a second confirmation.");
      if (target.id === user.id) throw new ItError("You can't change your own role.");
      await changeRole(target.id, z.string().min(2).max(40).parse(roleKey), user.id);
      return { ok: true, message: "Role changed; their sessions were signed out." };
    },
    "Couldn't change the role.",
    ["/it/users"],
  );
}

export async function userAction(userId: string, kind: "deactivate" | "reactivate" | "unlock" | "reset" | "sessions"): Promise<ActionResult> {
  const { user } = await requirePermission("it.users");
  return wrap(
    async () => {
      const uid = id.parse(userId);
      if (kind === "deactivate" || kind === "reactivate") {
        await setActive(uid, kind === "reactivate", user.id);
        return { ok: true, message: kind === "reactivate" ? "Reactivated." : "Deactivated and signed out." };
      }
      if (kind === "unlock") {
        await unlock(uid, user.id);
        return { ok: true, message: "Unlocked." };
      }
      if (kind === "sessions") {
        await endSessions(uid, user.id);
        return { ok: true, message: "All sessions signed out." };
      }
      const temp = await forceReset(uid, user.id);
      return { ok: true, message: "New temporary password set. Give it to the user privately.", secret: temp };
    },
    "Couldn't update the user.",
    ["/it/users"],
  );
}

export async function require2faAction(roleKeys: string[]): Promise<ActionResult> {
  const { user } = await requirePermission("it.users");
  return wrap(
    async () => {
      const roles = (await db.role.findMany({ select: { key: true } })).map((r) => r.key);
      await setRequire2fa(z.array(z.string()).parse(roleKeys).filter((k) => roles.includes(k)), user.id);
      return { ok: true, message: "Two-factor requirement saved." };
    },
    "Couldn't save.",
    ["/it/users"],
  );
}

// ── Roles ───────────────────────────────────────────────────────────────────

export async function setRolePermissionsAction(roleKey: string, keys: string[]): Promise<ActionResult> {
  const { user } = await requirePermission("it.roles");
  return wrap(
    async () => {
      const diff = await setRolePermissions(z.string().min(2).max(40).parse(roleKey), z.array(z.string().max(60)).max(200).parse(keys), user.id);
      return { ok: true, message: `Saved: ${diff.added.length} added, ${diff.removed.length} removed.` };
    },
    "Couldn't save the permissions.",
    ["/it/roles"],
  );
}

export async function cloneRoleAction(fromKey: string, key: string, label: string): Promise<ActionResult> {
  const { user } = await requirePermission("it.roles");
  return wrap(
    async () => {
      const r = await cloneRole(z.string().min(2).max(40).parse(fromKey), { key, label: z.string().trim().min(2, "Name the role.").max(60).parse(label) }, user.id);
      return { ok: true, message: `Role ${r.label} created.`, id: r.key };
    },
    "Couldn't clone the role.",
    ["/it/roles"],
  );
}

export async function deleteRoleAction(key: string): Promise<ActionResult> {
  const { user } = await requirePermission("it.roles");
  return wrap(
    async () => {
      await deleteRole(z.string().min(2).max(40).parse(key), user.id);
      return { ok: true, message: "Role deleted." };
    },
    "Couldn't delete the role.",
    ["/it/roles"],
  );
}

// ── Integrations ────────────────────────────────────────────────────────────

export async function saveSecretAction(key: string, value: string): Promise<ActionResult> {
  const { user } = await requirePermission("it.integrations");
  return wrap(
    async () => {
      const k = z.enum(SECRET_KEYS).parse(key) as SecretKey;
      await saveSecret(k, value.trim() || null, user.id);
      return { ok: true, message: value.trim() ? `${k} saved (encrypted).` : `${k} cleared.` };
    },
    "Couldn't save.",
    ["/it/integrations"],
  );
}

export async function rotateWebhookSecretAction(): Promise<ActionResult> {
  const { user } = await requirePermission("it.integrations");
  return wrap(
    async () => {
      const secret = await rotateWebhookSecret(user.id);
      return { ok: true, message: "New webhook secret saved. Set it as CRM_WEBHOOK_SECRET on the website now; old deliveries will fail until you do.", secret };
    },
    "Couldn't rotate the secret.",
    ["/it/integrations"],
  );
}

export async function testWebsiteAction(): Promise<ActionResult> {
  const { user } = await requirePermission("it.integrations");
  return wrap(
    async () => {
      if (!isWebsiteApiConfigured()) throw new ItError("Set the website base URL and API key first.");
      try {
        await websiteFetch({ method: "GET", path: "/orders?limit=1" });
      } catch (e) {
        throw new ItError(`The website answered: ${e instanceof Error ? e.message : String(e)}`);
      }
      await audit({ actorId: user.id, action: "UPDATE", entity: "Integration", entityId: "website", after: { test: "ok" } });
      return { ok: true, message: "Connected: the website API answered." };
    },
    "Couldn't reach the website.",
    [],
  );
}

export async function testEmailAction(to: string): Promise<ActionResult> {
  const { user } = await requirePermission("it.integrations");
  return wrap(
    async () => {
      const r = await sendMail({ to: z.email("Enter an email address.").parse(to), subject: "Pinta email test", text: "This is a test email from Pinta's IT console. If you received it, sending works." });
      await audit({ actorId: user.id, action: "UPDATE", entity: "Integration", entityId: "smtp", after: { test: r.delivered } });
      return r.delivered ? { ok: true, message: "Sent. Check the inbox." } : { ok: false, error: "SMTP isn't configured; the message was printed to the server log instead." };
    },
    "Couldn't send the test email.",
    [],
  );
}

// ── Settings, devices, privacy ──────────────────────────────────────────────

export async function saveItSettingAction(key: string, value: string): Promise<ActionResult> {
  const { user } = await requirePermission("it.settings");
  return wrap(
    async () => {
      const k = z.enum(["audit.retentionYears", "website.catalogWrite", "messaging.retentionDays", "assistant.enabled", "assistant.useClaude"]).parse(key);
      const v = k === "website.catalogWrite" || k.startsWith("assistant.") ? value === "true" : z.coerce.number().int().min(0).max(50 * 365).parse(value);
      const before = (await db.setting.findUnique({ where: { key: k } }))?.value;
      await db.setting.upsert({ where: { key: k }, create: { key: k, value: v }, update: { value: v } });
      await audit({ actorId: user.id, action: "UPDATE", entity: "Setting", entityId: k, before, after: v });
      return { ok: true, message: "Saved." };
    },
    "Couldn't save the setting.",
    ["/it/settings"],
  );
}

export async function revokeDeviceAction(deviceId: string): Promise<ActionResult> {
  const { user } = await requirePermission("it.settings");
  return wrap(
    async () => {
      const d = await db.kioskDevice.update({ where: { id: id.parse(deviceId) }, data: { revokedAt: new Date() } });
      await audit({ actorId: user.id, action: "UPDATE", entity: "KioskDevice", entityId: d.id, after: { revoked: true } });
      return { ok: true, message: `${d.name} revoked.` };
    },
    "Couldn't revoke the device.",
    ["/it/devices"],
  );
}

const dsr = z.object({
  kind: z.enum(["EXPORT", "CORRECTION", "ANONYMIZE"]),
  subjectType: z.enum(["Employee", "Customer"]),
  subjectId: id,
  details: z.string().trim().max(2000).optional(),
});

export async function logRequestAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("it.settings");
  return wrap(
    async () => {
      const v = dsr.parse(input);
      if (v.kind === "ANONYMIZE" && v.subjectType !== "Customer") throw new ItError("Employees aren't anonymized here: their records follow the labor-law retention periods. Handle separations through HR.");
      if (v.kind === "CORRECTION" && !v.details) throw new ItError("Describe what needs correcting.");
      const r = await db.dataSubjectRequest.create({ data: { kind: v.kind, subjectType: v.subjectType, subjectId: v.subjectId, details: v.details ?? null } });
      await audit({ actorId: user.id, action: "CREATE", entity: "DataSubjectRequest", entityId: r.id, after: r });
      return { ok: true, message: "Request logged.", id: r.id };
    },
    "Couldn't log the request.",
    ["/it/privacy"],
  );
}

export async function handleRequestAction(requestId: string, decision: "RUN" | "REJECT", note?: string): Promise<ActionResult> {
  const { user } = await requirePermission("it.settings");
  return wrap(
    async () => {
      const r = await db.dataSubjectRequest.findUniqueOrThrow({ where: { id: id.parse(requestId) } });
      if (r.status !== "PENDING") throw new ItError("Already handled.");
      if (decision === "REJECT") {
        await db.dataSubjectRequest.update({ where: { id: r.id }, data: { status: "REJECTED", handledById: user.id, handledAt: new Date(), details: `${r.details ?? ""}\nRejected: ${note ?? ""}`.trim() } });
        await audit({ actorId: user.id, action: "REJECT", entity: "DataSubjectRequest", entityId: r.id, after: { note } });
        return { ok: true, message: "Rejected." };
      }
      if (r.kind === "EXPORT") {
        const up = await exportSubject(r.subjectType as "Employee" | "Customer", r.subjectId, user.id, r.id);
        return up.itCanOpen ? { ok: true, message: "Export ready.", id: up.id } : { ok: true, message: "Export ready. It holds pay records, so HR and the employee were notified to download it." };
      }
      if (r.kind === "ANONYMIZE") {
        await anonymizeCustomer(r.subjectId, user.id, r.id);
        return { ok: true, message: "Customer anonymized." };
      }
      // Corrections are made by HR (employees) or Engineering (customers); IT records that it was passed on
      await db.dataSubjectRequest.update({ where: { id: r.id }, data: { status: "APPROVED", handledById: user.id, handledAt: new Date() } });
      await audit({ actorId: user.id, action: "APPROVE", entity: "DataSubjectRequest", entityId: r.id });
      return { ok: true, message: "Marked done. Make the correction in the employee's or customer's record." };
    },
    "Couldn't handle the request.",
    ["/it/privacy"],
  );
}
