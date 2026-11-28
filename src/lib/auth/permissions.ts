import "server-only";

import { redirect } from "next/navigation";

import type { PermissionKey } from "@/config/permissions";
import { db } from "@/lib/db";

import { getSession, type CurrentSession, type SessionUser } from "./session";

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403 | 404 = 403,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

/** Pure check against the user's permission set. */
export function can(
  user: Pick<SessionUser, "permissions"> | null | undefined,
  permission: PermissionKey,
): boolean {
  return Boolean(user?.permissions.has(permission));
}

export function canAny(
  user: Pick<SessionUser, "permissions"> | null | undefined,
  permissions: PermissionKey[],
): boolean {
  return permissions.some((p) => can(user, p));
}

/** Paths a signed-in user may reach before finishing the password / 2FA gates. */
const GATE_PATHS = ["/change-password", "/two-factor"];

/**
 * For pages and layouts: returns the session or redirects to /login, to
 * /change-password when a new password is required, to /two-factor when the
 * second factor is pending, or to the user's home with ?denied=1 when the
 * permission is missing.
 */
export async function requireUser(
  options: { permission?: PermissionKey | PermissionKey[]; path?: string } = {},
): Promise<CurrentSession> {
  const session = await getSession();
  if (!session)
    redirect(`/login${options.path ? `?next=${encodeURIComponent(options.path)}` : ""}`);
  const onGate = options.path ? GATE_PATHS.some((p) => options.path!.startsWith(p)) : false;
  if (!onGate) {
    if (session.user.mustChangePassword) redirect("/change-password");
    if (session.user.twoFactorEnabled && !session.twoFactorPassed) redirect("/two-factor");
  }
  if (options.permission) {
    const perms = Array.isArray(options.permission) ? options.permission : [options.permission];
    if (!canAny(session.user, perms)) redirect(`${session.user.homePath}?denied=1`);
  }
  return session;
}

/**
 * For server actions and route handlers: throws AuthError instead of redirecting.
 * Also enforces the password-change and 2FA gates.
 */
export async function requirePermission(
  permission?: PermissionKey | PermissionKey[],
): Promise<CurrentSession> {
  const session = await getSession();
  if (!session) throw new AuthError("Please sign in again.", 401);
  if (session.user.mustChangePassword) throw new AuthError("Change your password first.", 403);
  if (session.user.twoFactorEnabled && !session.twoFactorPassed) {
    throw new AuthError("Two-factor verification required.", 403);
  }
  if (permission) {
    const perms = Array.isArray(permission) ? permission : [permission];
    if (!canAny(session.user, perms)) throw new AuthError("You don't have access to that.", 403);
  }
  return session;
}

/** Own record, or anyone with HR view, or a crew lead viewing field crew. */
export async function canViewEmployee(user: SessionUser, employeeId: string): Promise<boolean> {
  if (user.employeeId === employeeId) return true;
  if (can(user, "hr.view")) return true;
  if (can(user, "hr.crewList")) {
    const e = await db.employee.findUnique({
      where: { id: employeeId },
      select: { isApplicatorField: true },
    });
    return Boolean(e?.isApplicatorField);
  }
  return false;
}

/** Salary figures: ADMIN only, or the employee's own payslip context. */
export function canViewSalary(user: SessionUser, employeeId: string): boolean {
  return can(user, "hr.viewSalary") || user.employeeId === employeeId;
}
