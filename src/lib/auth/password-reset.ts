import "server-only";

import { audit } from "@/lib/audit";
import { randomToken, sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { env } from "@/lib/env";

import { RESET_TOKEN_TTL_MS } from "./constants";

/**
 * Creates a single-use reset token (stored hashed) and e-mails the link to the account's own
 * address. Not a server action: callers (forgot-password, IT's "reset password") check first.
 * Security review 2026-12: it used to be exported from a "use server" file and take the e-mail
 * as an argument, so anyone could request a reset link for any account sent to themselves.
 */
export async function issuePasswordReset(userId: string, issuedById: string | null) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, isActive: true } });
  if (!user?.isActive) return;
  const token = randomToken(32);
  await db.passwordResetToken.create({
    data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS), issuedById },
  });
  const link = `${env().APP_URL}/reset-password/${token}`;
  await sendMail({
    to: user.email,
    subject: "Reset your Pinta password",
    text: `Someone asked to reset your Pinta password.\n\nOpen this link within 30 minutes to choose a new one:\n${link}\n\nIf it wasn't you, ignore this email; your password stays the same.`,
  });
  await audit({ actorId: issuedById ?? userId, action: "PASSWORD_RESET_REQUEST", entity: "User", entityId: userId });
}
