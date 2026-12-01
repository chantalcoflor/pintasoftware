import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { cn } from "@/lib/utils";
import { CloneRole, DeleteRole, PermissionMatrix } from "@/modules/it/components/it-client";

export const metadata: Metadata = { title: "Roles" };

export default async function RolesPage({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  await requireUser({ permission: "it.roles", path: "/it/roles" });
  const sp = await searchParams;
  const [roles, perms] = await Promise.all([
    db.role.findMany({ orderBy: [{ isBuiltIn: "desc" }, { label: "asc" }], include: { permissions: true, _count: { select: { users: true } } } }),
    db.permission.findMany({ orderBy: [{ module: "asc" }, { key: "asc" }] }),
  ]);
  const role = roles.find((r) => r.key === sp.role) ?? roles[0]!;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Roles and permissions</h1>
        <p className="text-sm text-muted-foreground">Permissions are data: changing them or adding a role needs no code. Every change is audited; users pick it up on their next page.</p>
      </div>
      <nav aria-label="Roles" className="flex flex-wrap gap-2">
        {roles.map((r) => (
          <Link key={r.key} href={`?role=${r.key}`} aria-current={r.key === role.key ? "page" : undefined} className={cn("min-h-9 rounded-full border px-3 py-1.5 text-sm", r.key === role.key ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted")}>
            {r.label} <span className="text-xs text-muted-foreground">{r._count.users}</span>
          </Link>
        ))}
      </nav>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>
              {role.label} <span className="font-mono text-xs text-muted-foreground">{role.key}</span>
            </CardTitle>
            <CardDescription>
              {role.description ?? ""} Lands on {role.homePath}. {role.isBuiltIn ? "Built-in role." : "Custom role."} IT never gets salary permissions.
            </CardDescription>
          </div>
          {!role.isBuiltIn ? <DeleteRole roleKey={role.key} /> : null}
        </CardHeader>
        <CardContent>
          <PermissionMatrix key={role.key} roleKey={role.key} all={perms.map((p) => ({ key: p.key, label: p.label, module: p.module }))} current={role.permissions.map((p) => p.permissionKey)} locked={false} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Clone a role</CardTitle>
          <CardDescription>Start a new role (for example SUPERVISOR or WAREHOUSE) from an existing one, then adjust its permissions.</CardDescription>
        </CardHeader>
        <CardContent>
          <CloneRole roles={roles.map((r) => ({ key: r.key, label: r.label }))} />
        </CardContent>
      </Card>
    </div>
  );
}
