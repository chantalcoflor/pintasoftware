import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";

import { db } from "@/lib/db";
import { randomToken, sha256 } from "@/lib/crypto";
import { requestMeta } from "@/lib/request";

import {
  ABSOLUTE_TIMEOUT_MS,
  IDLE_TIMEOUT_MS,
  REMEMBER_TIMEOUT_MS,
  SESSION_COOKIE,
  TOUCH_INTERVAL_MS,
} from "./constants";

/**
 * Database sessions (Auth.js `Session` table). The cookie holds a random token;
 * the database stores only its SHA-256. Idle timeout 8 h, absolute 12 h, or
 * 14 days with "Remember this device". Deactivated users lose their session on
 * the next request.
 */

export interface SessionUser {
  id: string;
  name: string | null;
  email: string;
  username: string;
  roleKey: string;
  roleLabel: string;
  homePath: string;
  employeeId: string | null;
  employeeNo: string | null;
  departmentId: string | null;
  mustChangePassword: boolean;
  twoFactorEnabled: boolean;
  permissions: ReadonlySet<string>;
}

export interface CurrentSession {
  id: string;
  twoFactorPassed: boolean;
  user: SessionUser;
}

const secure = process.env.NODE_ENV === "production";

export async function createSession(
  userId: string,
  rememberDevice: boolean,
  twoFactorPassed: boolean,
) {
  const token = randomToken(32);
  const now = Date.now();
  const absolute = new Date(now + (rememberDevice ? REMEMBER_TIMEOUT_MS : ABSOLUTE_TIMEOUT_MS));
  const meta = await requestMeta();
  await db.session.create({
    data: {
      sessionToken: sha256(token),
      userId,
      expires: rememberDevice ? absolute : new Date(now + IDLE_TIMEOUT_MS),
      absoluteExpiry: absolute,
      rememberDevice,
      twoFactorPassed,
      ip: meta.ip,
      userAgent: meta.userAgent?.slice(0, 500),
    },
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    ...(rememberDevice ? { expires: absolute } : {}),
  });
}

async function readToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** The signed-in session for this request, or null. Cached per request. */
export const getSession = cache(async (): Promise<CurrentSession | null> => {
  const token = await readToken();
  if (!token) return null;
  const row = await db.session.findUnique({
    where: { sessionToken: sha256(token) },
    include: {
      user: {
        include: {
          role: { include: { permissions: { select: { permissionKey: true } } } },
          employee: {
            select: { employeeNo: true, departmentId: true, firstName: true, lastName: true },
          },
        },
      },
    },
  });
  if (!row) return null;
  const now = new Date();
  const expired = row.expires <= now || (row.absoluteExpiry !== null && row.absoluteExpiry <= now);
  if (expired || !row.user.isActive) {
    await db.session.delete({ where: { id: row.id } }).catch(() => undefined);
    return null;
  }
  if (!row.rememberDevice && now.getTime() - row.lastActivityAt.getTime() > TOUCH_INTERVAL_MS) {
    const idle = new Date(now.getTime() + IDLE_TIMEOUT_MS);
    const capped = row.absoluteExpiry && row.absoluteExpiry < idle ? row.absoluteExpiry : idle;
    await db.session
      .update({ where: { id: row.id }, data: { lastActivityAt: now, expires: capped } })
      .catch(() => undefined);
  }
  const u = row.user;
  const displayName =
    u.name ?? (u.employee ? `${u.employee.firstName} ${u.employee.lastName}` : u.username);
  return {
    id: row.id,
    twoFactorPassed: row.twoFactorPassed,
    user: {
      id: u.id,
      name: displayName,
      email: u.email,
      username: u.username,
      roleKey: u.roleKey,
      roleLabel: u.role.label,
      homePath: u.role.homePath,
      employeeId: u.employeeId,
      employeeNo: u.employee?.employeeNo ?? null,
      departmentId: u.employee?.departmentId ?? null,
      mustChangePassword: u.mustChangePassword,
      twoFactorEnabled: u.twoFactorEnabled,
      permissions: new Set(u.role.permissions.map((p) => p.permissionKey)),
    },
  };
});

export async function markTwoFactorPassed(sessionId: string) {
  await db.session.update({ where: { id: sessionId }, data: { twoFactorPassed: true } });
}

export async function destroySession() {
  const token = await readToken();
  if (token) await db.session.deleteMany({ where: { sessionToken: sha256(token) } });
  (await cookies()).delete(SESSION_COOKIE);
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string) {
  await db.session.deleteMany({
    where: { userId, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
  });
}
