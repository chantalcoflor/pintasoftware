"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { randomToken, sha256 } from "@/lib/crypto";
import { sendMail } from "@/lib/email";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { requestMeta } from "@/lib/request";

import { LOCKOUT_MS, MAX_FAILED_LOGINS, RESET_TOKEN_TTL_MS } from "./constants";
import { classifyIdentifier } from "./identifiers";
import { burnPasswordCheck, checkPasswordPolicy, hashPassword, verifyPassword } from "./password";
import {
  createSession,
  destroySession,
  getSession,
  markTwoFactorPassed,
  revokeAllSessions,
} from "./session";
import { newTotpSecret, totpQrDataUrl, verifyTotp } from "./totp";

export interface FormState {
  error?: string;
  errors?: string[];
  ok?: boolean;
  message?: string;
}

const GENERIC_LOGIN_ERROR = "Wrong login or password.";

/** Only same-site relative paths are allowed as ?next targets. */
function safeNext(next: unknown): string | null {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//")) return null;
  if (next.startsWith("/login") || next.startsWith("/api")) return null;
  return next;
}

const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(500),
  remember: z.string().optional(),
  next: z.string().optional(),
});

async function findUserByIdentifier(raw: string) {
  const id = classifyIdentifier(raw);
  const include = { role: true } as const;
  if (id.kind === "email") return db.user.findUnique({ where: { email: id.value }, include });
  if (id.kind === "employeeNo") {
    return db.user.findFirst({ where: { employee: { employeeNo: id.value } }, include });
  }
  // Usernames are stored lowercase; employee numbers also work as usernames.
  return db.user.findUnique({ where: { username: id.value }, include });
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Enter your login and password." };
  const { identifier, password, remember, next } = parsed.data;

  const { ip } = await requestMeta();
  if (!(await rateLimit(`login:ip:${ip ?? "unknown"}`, 30, 15 * 60 * 1000))) {
    return { error: "Too many sign-in attempts from this network. Try again in 15 minutes." };
  }

  const user = await findUserByIdentifier(identifier);
  if (!user) {
    await burnPasswordCheck(password);
    await audit({
      action: "LOGIN_FAILED",
      entity: "User",
      after: { identifier: identifier.slice(0, 100) },
    });
    return { error: GENERIC_LOGIN_ERROR };
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    await burnPasswordCheck(password);
    const mins = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000);
    return {
      error: `This account is locked after too many attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}, or contact IT.`,
    };
  }

  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid || !user.isActive) {
    const failed = user.failedLoginCount + 1;
    const lock = failed >= MAX_FAILED_LOGINS;
    await db.user.update({
      where: { id: user.id },
      data: lock
        ? { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + LOCKOUT_MS) }
        : { failedLoginCount: failed },
    });
    await audit({
      actorId: user.id,
      action: lock ? "LOCKOUT" : "LOGIN_FAILED",
      entity: "User",
      entityId: user.id,
      after: { failed },
    });
    if (lock) return { error: "Too many failed attempts. This account is locked for 15 minutes." };
    return { error: GENERIC_LOGIN_ERROR };
  }

  await db.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
  });
  await createSession(user.id, remember === "on", !user.twoFactorEnabled);
  await audit({ actorId: user.id, action: "LOGIN", entity: "User", entityId: user.id });

  if (user.mustChangePassword) redirect("/change-password");
  if (user.twoFactorEnabled)
    redirect(`/two-factor${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  redirect(safeNext(next) ?? user.role.homePath);
}

export async function logoutAction(): Promise<void> {
  const session = await getSession();
  if (session)
    await audit({
      actorId: session.user.id,
      action: "LOGOUT",
      entity: "User",
      entityId: session.user.id,
    });
  await destroySession();
  redirect("/login");
}

const changeSchema = z
  .object({
    current: z.string().min(1, "Enter your current password."),
    password: z.string().min(1),
    confirm: z.string().min(1),
  })
  .refine((v) => v.password === v.confirm, {
    message: "The new passwords don't match.",
    path: ["confirm"],
  });

export async function changePasswordAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await getSession();
  if (!session) redirect("/login");
  const parsed = changeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: parsed.error.issues.map((i) => i.message) };
  const user = await db.user.findUniqueOrThrow({ where: { id: session.user.id } });
  if (!(await verifyPassword(user.passwordHash, parsed.data.current))) {
    return { error: "Your current password is wrong." };
  }
  if (parsed.data.password === parsed.data.current)
    return { error: "Choose a password you haven't just used." };
  const policy = checkPasswordPolicy(parsed.data.password, {
    email: user.email,
    username: user.username,
  });
  if (!policy.ok) return { errors: policy.errors };
  await db.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(parsed.data.password),
      mustChangePassword: false,
      passwordChangedAt: new Date(),
    },
  });
  await revokeAllSessions(user.id, session.id);
  await audit({ actorId: user.id, action: "PASSWORD_CHANGE", entity: "User", entityId: user.id });
  redirect(`${session.user.homePath}?passwordChanged=1`);
}

export async function forgotPasswordAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const identifier = String(formData.get("identifier") ?? "").trim();
  const done: FormState = {
    ok: true,
    message:
      "If that account exists, we've sent a reset link to its email. The link works for 30 minutes.",
  };
  if (!identifier) return { error: "Enter your email, username or employee no." };
  const { ip } = await requestMeta();
  if (!(await rateLimit(`forgot:ip:${ip ?? "unknown"}`, 5, 15 * 60 * 1000))) return done;
  const user = await findUserByIdentifier(identifier);
  if (!user || !user.isActive) return done;
  await issuePasswordReset(user.id, user.email, null);
  return done;
}

/** Creates a single-use reset token (stored hashed) and e-mails the link. */
export async function issuePasswordReset(userId: string, email: string, issuedById: string | null) {
  const token = randomToken(32);
  await db.passwordResetToken.create({
    data: {
      userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      issuedById,
    },
  });
  const link = `${env().APP_URL}/reset-password/${token}`;
  await sendMail({
    to: email,
    subject: "Reset your Pinta password",
    text: `Someone asked to reset your Pinta password.\n\nOpen this link within 30 minutes to choose a new one:\n${link}\n\nIf it wasn't you, ignore this email; your password stays the same.`,
  });
  await audit({
    actorId: issuedById ?? userId,
    action: "PASSWORD_RESET_REQUEST",
    entity: "User",
    entityId: userId,
  });
}

export async function resetPasswordAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password !== confirm) return { error: "The passwords don't match." };
  const row = await db.passwordResetToken.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });
  if (!row || row.usedAt || row.expiresAt < new Date()) {
    return { error: "This reset link has expired or was already used. Ask for a new one." };
  }
  const policy = checkPasswordPolicy(password, {
    email: row.user.email,
    username: row.user.username,
  });
  if (!policy.ok) return { errors: policy.errors };
  await db.$transaction([
    db.user.update({
      where: { id: row.userId },
      data: {
        passwordHash: await hashPassword(password),
        mustChangePassword: false,
        failedLoginCount: 0,
        lockedUntil: null,
        passwordChangedAt: new Date(),
      },
    }),
    db.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    db.session.deleteMany({ where: { userId: row.userId } }),
  ]);
  await audit({
    actorId: row.userId,
    action: "PASSWORD_RESET",
    entity: "User",
    entityId: row.userId,
  });
  redirect("/login?reset=1");
}

export async function verifyTwoFactorAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await getSession();
  if (!session) redirect("/login");
  const code = String(formData.get("code") ?? "");
  const { ip } = await requestMeta();
  if (!(await rateLimit(`2fa:${session.user.id}:${ip ?? ""}`, 8, 15 * 60 * 1000))) {
    return { error: "Too many attempts. Wait 15 minutes and try again." };
  }
  const user = await db.user.findUniqueOrThrow({ where: { id: session.user.id } });
  if (!user.twoFactorSecret || !verifyTotp(code, user.twoFactorSecret)) {
    await audit({
      actorId: user.id,
      action: "TWO_FACTOR_FAILED",
      entity: "User",
      entityId: user.id,
    });
    return { error: "That code didn't work. Check your authenticator app and try again." };
  }
  await markTwoFactorPassed(session.id);
  redirect(safeNext(formData.get("next")) ?? session.user.homePath);
}

/** Step 1 of enrolment: create a pending secret and return its QR code. */
export async function startTwoFactorSetup(): Promise<{ qr: string; secret: string }> {
  const session = await getSession();
  if (!session) redirect("/login");
  const { secret, encrypted } = newTotpSecret();
  await db.user.update({
    where: { id: session.user.id },
    data: { twoFactorSecret: encrypted, twoFactorEnabled: false },
  });
  return { qr: await totpQrDataUrl(secret, session.user.email), secret };
}

/** Step 2: confirm the first code and turn 2FA on. */
export async function confirmTwoFactorSetup(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await getSession();
  if (!session) redirect("/login");
  const user = await db.user.findUniqueOrThrow({ where: { id: session.user.id } });
  if (
    !user.twoFactorSecret ||
    !verifyTotp(String(formData.get("code") ?? ""), user.twoFactorSecret)
  ) {
    return {
      error: "That code didn't match. Scan the QR code again and enter the current 6-digit code.",
    };
  }
  await db.user.update({ where: { id: user.id }, data: { twoFactorEnabled: true } });
  await markTwoFactorPassed(session.id);
  await audit({
    actorId: user.id,
    action: "TWO_FACTOR_ENABLED",
    entity: "User",
    entityId: user.id,
  });
  redirect(`${session.user.homePath}?twoFactor=1`);
}
