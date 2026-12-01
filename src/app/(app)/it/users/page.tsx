import type { Metadata } from "next";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { NewUserForm, Require2fa, UserRow } from "@/modules/it/components/it-client";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; show?: string }> }) {
  const { user } = await requireUser({ permission: "it.users", path: "/it/users" });
  const sp = await searchParams;
  const q = sp.q?.trim();
  const now = new Date();
  const [users, roles, employees, twofa] = await Promise.all([
    db.user.findMany({
      where: { ...(sp.show === "inactive" ? { isActive: false } : sp.show === "all" ? {} : { isActive: true }), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { username: { contains: q, mode: "insensitive" } }] } : {}) },
      orderBy: { name: "asc" },
      // IT sees accounts, never salaries or 201 contents: only the linked employee's number and name
      select: { id: true, name: true, email: true, username: true, roleKey: true, isActive: true, lockedUntil: true, lastLoginAt: true, twoFactorEnabled: true, mustChangePassword: true, employee: { select: { employeeNo: true } } },
    }),
    db.role.findMany({ orderBy: { label: "asc" }, select: { key: true, label: true } }),
    db.employee.findMany({ where: { user: { is: null }, status: { notIn: ["RESIGNED", "TERMINATED", "RETIRED"] } }, orderBy: { lastName: "asc" }, select: { id: true, employeeNo: true, firstName: true, lastName: true } }),
    db.setting.findUnique({ where: { key: "security.require2faRoles" } }),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
        <p className="text-sm text-muted-foreground">Logins, roles, passwords and sessions. Changing anyone to or from Admin needs a second confirmation and tells every Admin.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>New login</CardTitle>
          <CardDescription>The temporary password is shown once; they choose their own at first sign-in.</CardDescription>
        </CardHeader>
        <CardContent>
          <NewUserForm roles={roles} employees={employees.map((e) => ({ id: e.id, label: `${e.lastName}, ${e.firstName}${e.employeeNo ? ` (${e.employeeNo})` : ""}` }))} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Two-factor sign-in</CardTitle>
          <CardDescription>Roles that must use an authenticator app.</CardDescription>
        </CardHeader>
        <CardContent>
          <Require2fa roles={roles} current={(twofa?.value as string[] | undefined) ?? []} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-2">
          <CardTitle>{users.length} account(s)</CardTitle>
          <form className="flex flex-wrap items-end gap-2">
            <input name="q" defaultValue={q ?? ""} aria-label="Search users" placeholder="Name, email, username" className="h-11 rounded-lg border border-input bg-transparent px-3 text-sm sm:h-9" />
            <select name="show" defaultValue={sp.show ?? "active"} aria-label="Which accounts" className="h-11 rounded-lg border border-input bg-transparent px-3 text-sm sm:h-9">
              <option value="active">Active</option>
              <option value="inactive">Deactivated</option>
              <option value="all">All</option>
            </select>
            <button type="submit" className="min-h-11 rounded-lg border px-3 text-sm hover:bg-muted sm:min-h-9">
              Show
            </button>
          </form>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {users.map((u) => {
              const locked = Boolean(u.lockedUntil && u.lockedUntil > now);
              return (
                <li key={u.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{u.name ?? u.email}</span>
                    <span className="text-muted-foreground">
                      {u.email}
                      {u.username ? ` · ${u.username}` : ""}
                      {u.employee?.employeeNo ? ` · employee ${u.employee.employeeNo}` : " · no 201 record"}
                    </span>
                    {!u.isActive ? <StatusBadge status="CLOSED" label="Deactivated" /> : null}
                    {locked ? <StatusBadge status="REJECTED" label="Locked" /> : null}
                    {u.twoFactorEnabled ? <StatusBadge status="APPROVED" label="2FA on" /> : null}
                    {u.mustChangePassword ? <StatusBadge status="PENDING" label="Must change password" /> : null}
                    <span className="text-xs text-muted-foreground">last sign-in {u.lastLoginAt ? formatManila(u.lastLoginAt, "MMM d, h:mm a") : "never"}</span>
                  </div>
                  <UserRow u={{ id: u.id, name: u.name ?? u.email, roleKey: u.roleKey, isActive: u.isActive, locked }} roles={roles} self={u.id === user.id} />
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
