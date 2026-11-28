import { FileUp, Network, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { EmployeeTable } from "@/modules/hr/components/employee-table";
import { getTabCounts, listEmployees, type EmployeeTab } from "@/modules/hr/queries";

export const metadata: Metadata = { title: "Employees" };

const TABS: Array<{ key: EmployeeTab; label: string }> = [
  { key: "all", label: "All active" },
  { key: "regular", label: "Regular" },
  { key: "probationary", label: "Probationary" },
  { key: "contract", label: "Contractual / project" },
  { key: "separated", label: "Separated" },
];

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { user } = await requireUser({
    permission: ["hr.view", "hr.manage"],
    path: "/admin/hr/employees",
  });
  const { tab: raw } = await searchParams;
  const tab = (TABS.some((t) => t.key === raw) ? raw : "all") as EmployeeTab;
  const [rows, counts, departments] = await Promise.all([
    listEmployees(user, tab),
    getTabCounts(),
    db.department.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  const manage = can(user, "hr.manage");
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Employees</h1>
          <p className="text-sm text-muted-foreground">
            201 files, status and probation for everyone at CPPMI.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" render={<Link href="/admin/hr/org-chart" />}>
            <Network data-icon="inline-start" /> Org chart
          </Button>
          {manage ? (
            <>
              <Button variant="outline" render={<Link href="/admin/hr/import" />}>
                <FileUp data-icon="inline-start" /> Import
              </Button>
              <Button render={<Link href="/admin/hr/employees/new" />}>
                <UserPlus data-icon="inline-start" /> Add employee
              </Button>
            </>
          ) : null}
        </div>
      </div>
      <nav aria-label="Employee status" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/admin/hr/employees?tab=${t.key}`}
            aria-current={t.key === tab ? "page" : undefined}
            className={cn(
              "-mb-px flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm whitespace-nowrap",
              t.key === tab
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">
              {counts[t.key]}
            </span>
          </Link>
        ))}
      </nav>
      <EmployeeTable
        rows={rows}
        tab={tab}
        today={toManilaYmd()}
        showSalary={can(user, "hr.viewSalary")}
        departments={departments}
      />
    </div>
  );
}
