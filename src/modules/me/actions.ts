"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { verifyPassword } from "@/lib/auth/password";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { pesosToCentavos } from "@/lib/money";
import { notify, usersWithRoles } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { isLocale, LOCALE_COOKIE } from "@/i18n/config";
import { generateHrDocument } from "@/modules/hr/documents";
import { addLoanEntry } from "@/modules/payroll/service";
import { kioskPinHash } from "@/modules/timekeeping/service";

import { PPE_ITEMS } from "./ppe";
import { setReauthCookie } from "./reauth";

export interface MeResult {
  ok: boolean;
  error?: string;
  message?: string;
}

const id = z.string().min(5).max(40);

// ── Language ────────────────────────────────────────────────────────────────

export async function setLocaleAction(locale: string): Promise<MeResult> {
  const { user } = await requirePermission();
  if (!isLocale(locale)) return { ok: false, error: "Unknown language." };
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  await db.user.update({ where: { id: user.id }, data: { locale } });
  revalidatePath("/", "layout");
  return { ok: true };
}

// ── Web push ────────────────────────────────────────────────────────────────

const subscription = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

export async function savePushSubscriptionAction(input: unknown, userAgent?: string): Promise<MeResult> {
  const { user } = await requirePermission();
  const s = subscription.safeParse(input);
  if (!s.success) return { ok: false, error: "This browser sent an invalid subscription." };
  const data = { userId: user.id, p256dh: s.data.keys.p256dh, auth: s.data.keys.auth, userAgent: userAgent?.slice(0, 200) ?? null };
  await db.pushSubscription.upsert({ where: { endpoint: s.data.endpoint }, create: { endpoint: s.data.endpoint, ...data }, update: data });
  return { ok: true, message: "Notifications are on for this phone." };
}

export async function removePushSubscriptionAction(endpoint: string): Promise<MeResult> {
  const { user } = await requirePermission();
  await db.pushSubscription.deleteMany({ where: { endpoint, userId: user.id } });
  return { ok: true, message: "Notifications are off for this phone." };
}

// ── Re-authentication before payslips ───────────────────────────────────────

/** Password or 4-digit kiosk PIN. 5 tries per 10 minutes. */
export async function reauthAction(secret: string): Promise<MeResult> {
  const { user } = await requirePermission();
  if (!(await rateLimit(`reauth:${user.id}`, 5, 10 * 60_000))) return { ok: false, error: "Too many tries. Wait 10 minutes." };
  const u = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true, kioskPinHash: true } });
  const v = secret.trim();
  const ok = /^\d{4}$/.test(v) ? Boolean(u.kioskPinHash && u.kioskPinHash === kioskPinHash(user.id, v)) : v.length > 0 && (await verifyPassword(u.passwordHash, v));
  if (!ok) {
    await audit({ actorId: user.id, action: "REAUTH_FAILED", entity: "User", entityId: user.id });
    return { ok: false, error: "wrong" };
  }
  await setReauthCookie(user.id);
  return { ok: true };
}

// ── Safety gear check before work ───────────────────────────────────────────

export async function savePpeCheckAction(jobOrderId: string, items: string[]): Promise<MeResult> {
  const { user } = await requirePermission("me.jobs");
  if (!user.employeeId) return { ok: false, error: "Your account isn't linked to an employee record." };
  const job = id.parse(jobOrderId);
  const assigned = await db.jobAssignment.findFirst({ where: { jobOrderId: job, employeeId: user.employeeId } });
  if (!assigned) return { ok: false, error: "You're not on this job's crew." };
  const picked = [...new Set(items)].filter((i): i is (typeof PPE_ITEMS)[number] => (PPE_ITEMS as readonly string[]).includes(i));
  const date = new Date(`${toManilaYmd()}T00:00:00Z`);
  await db.ppeCheck.upsert({
    where: { jobOrderId_employeeId_date: { jobOrderId: job, employeeId: user.employeeId, date } },
    create: { jobOrderId: job, employeeId: user.employeeId, date, items: picked },
    update: { items: picked },
  });
  revalidatePath("/me");
  return { ok: true };
}

// ── COE and cash advance requests ───────────────────────────────────────────

async function hrIds() {
  const rows = await db.user.findMany({ where: { isActive: true, role: { permissions: { some: { permissionKey: "hr.manage" } } } }, select: { id: true } });
  return rows.map((r) => r.id);
}

export async function requestCoeAction(purpose: string): Promise<MeResult> {
  const { user } = await requirePermission();
  if (!user.employeeId) return { ok: false, error: "Your account isn't linked to an employee record." };
  const p = z.string().trim().min(3, "Say what the COE is for.").max(200).safeParse(purpose);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message };
  const open = await db.selfServiceRequest.count({ where: { employeeId: user.employeeId, kind: "COE", status: "PENDING" } });
  if (open) return { ok: false, error: "You already have a COE request waiting." };
  const r = await db.selfServiceRequest.create({ data: { employeeId: user.employeeId, kind: "COE", purpose: p.data } });
  await audit({ actorId: user.id, action: "CREATE", entity: "SelfServiceRequest", entityId: r.id, after: { kind: "COE", purpose: p.data } });
  await notify(await hrIds(), { kind: "hr.coe_request", title: "COE request", body: `${user.name} needs a Certificate of Employment for: ${p.data}.`, href: "/admin/hr/requests" });
  revalidatePath("/me/requests");
  return { ok: true, message: "Request sent to HR. You'll be notified when it's ready." };
}

const cashSchema = z.object({
  amount: z.coerce.number().positive("Enter an amount.").max(100_000, "Ask HR directly for more than ₱100,000."),
  instalments: z.coerce.number().int().min(1).max(12),
  reason: z.string().trim().min(3, "Give a short reason.").max(300),
});

/** [CONFIRM] whether CPPMI grants cash advances through Pinta, and the limits. */
export async function requestCashAdvanceAction(input: { amount: string; instalments: string; reason: string }): Promise<MeResult> {
  const { user } = await requirePermission();
  if (!user.employeeId) return { ok: false, error: "Your account isn't linked to an employee record." };
  const v = cashSchema.safeParse(input);
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message };
  const open = await db.selfServiceRequest.count({ where: { employeeId: user.employeeId, kind: "CASH_ADVANCE", status: "PENDING" } });
  if (open) return { ok: false, error: "You already have a cash advance request waiting." };
  const amountCentavos = pesosToCentavos(v.data.amount);
  const r = await db.selfServiceRequest.create({ data: { employeeId: user.employeeId, kind: "CASH_ADVANCE", purpose: v.data.reason, amountCentavos, instalments: v.data.instalments } });
  await audit({ actorId: user.id, action: "CREATE", entity: "SelfServiceRequest", entityId: r.id, after: { kind: "CASH_ADVANCE", amountCentavos, instalments: v.data.instalments } });
  await notify(await usersWithRoles(["ADMIN"]), { kind: "hr.cash_advance", title: "Cash advance request", body: `${user.name} asked for a cash advance.`, href: "/admin/hr/requests" });
  revalidatePath("/me/requests");
  return { ok: true, message: "Request sent to HR." };
}

export async function cancelSelfServiceAction(requestId: string): Promise<MeResult> {
  const { user } = await requirePermission();
  const r = await db.selfServiceRequest.findUnique({ where: { id: id.parse(requestId) } });
  if (!r || r.employeeId !== user.employeeId) return { ok: false, error: "Request not found." };
  if (r.status !== "PENDING") return { ok: false, error: "Only waiting requests can be cancelled." };
  await db.selfServiceRequest.update({ where: { id: r.id }, data: { status: "CANCELLED" } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "SelfServiceRequest", entityId: r.id, after: { status: "CANCELLED" } });
  revalidatePath("/me/requests");
  return { ok: true, message: "Request cancelled." };
}

/** HR approves (COE: generates the certificate into the 201 file; cash advance: opens the loan) or rejects. */
export async function decideSelfServiceAction(requestId: string, approve: boolean, note?: string): Promise<MeResult> {
  const { user } = await requirePermission("hr.manage");
  const r = await db.selfServiceRequest.findUnique({ where: { id: id.parse(requestId) }, include: { employee: { include: { user: { select: { id: true } } } } } });
  if (!r) return { ok: false, error: "Request not found." };
  if (r.status !== "PENDING") return { ok: false, error: "Already decided." };
  if (!approve && !note?.trim()) return { ok: false, error: "Give a reason for rejecting." };
  let resultId: string | null = null;
  if (approve && r.kind === "COE") {
    resultId = await generateHrDocument({ templateKey: "COE", employeeId: r.employeeId, actorId: user.id, extra: { purpose: r.purpose ?? "whatever legal purpose it may serve" } });
  }
  if (approve && r.kind === "CASH_ADVANCE") {
    const amount = r.amountCentavos ?? 0;
    const instalments = r.instalments ?? 1;
    const entry = await addLoanEntry({ employeeId: r.employeeId, type: "CASH_ADVANCE", kind: "NEW", amount, instalment: Math.ceil(amount / instalments), date: toManilaYmd(), note: `Self-service request: ${r.purpose ?? ""}`.slice(0, 300) }, user.id);
    resultId = entry.id;
  }
  await db.selfServiceRequest.update({ where: { id: r.id }, data: { status: approve ? "APPROVED" : "REJECTED", decidedById: user.id, decidedAt: new Date(), decisionNote: note?.trim() || null, resultId } });
  await audit({ actorId: user.id, action: approve ? "APPROVE" : "REJECT", entity: "SelfServiceRequest", entityId: r.id, after: { kind: r.kind, resultId, note } });
  const what = r.kind === "COE" ? "certificate of employment" : "cash advance";
  if (r.employee.user) {
    await notify([r.employee.user.id], {
      kind: "selfservice.decided",
      title: approve ? `Your ${what} request was approved` : `Your ${what} request wasn't approved`,
      body: approve ? (r.kind === "COE" ? "Download it from My requests." : "It will be deducted from your pay each cut-off.") : note,
      href: "/me/requests",
    });
  }
  revalidatePath("/admin/hr/requests");
  return { ok: true, message: approve ? (r.kind === "COE" ? "COE generated and saved to the 201 file." : "Approved; the cash advance is on the loan ledger.") : "Rejected." };
}
