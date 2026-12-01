import "server-only";

import { createHmac } from "node:crypto";

import { cookies } from "next/headers";

import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";

/** Opening your own payslip asks for your password or kiosk PIN again; the proof lasts 10 minutes. */
export const REAUTH_COOKIE = "pinta_reauth";
export const REAUTH_TTL_S = 10 * 60;

const sign = (userId: string, exp: number) => createHmac("sha256", env().AUTH_SECRET).update(`reauth:${userId}:${exp}`).digest("base64url");

export function reauthToken(userId: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + REAUTH_TTL_S;
  return `${exp}.${sign(userId, exp)}`;
}

export function isReauthValid(userId: string, token: string | undefined, now = Date.now()) {
  if (!token) return false;
  const [expS, mac] = token.split(".");
  const exp = Number(expS);
  if (!Number.isFinite(exp) || !mac || exp * 1000 < now) return false;
  return safeEqual(mac, sign(userId, exp));
}

export async function setReauthCookie(userId: string) {
  (await cookies()).set(REAUTH_COOKIE, reauthToken(userId), { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: REAUTH_TTL_S });
}

export async function hasRecentReauth(userId: string) {
  return isReauthValid(userId, (await cookies()).get(REAUTH_COOKIE)?.value);
}
