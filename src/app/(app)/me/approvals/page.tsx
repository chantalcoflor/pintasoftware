import type { Metadata } from "next";

import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { SupervisorApproveButton } from "@/modules/leave/components/supervisor-approve-button";

export const metadata: Metadata = { title: "Crew approvals" };

/** Supervisors' first-step approvals (when the two-step leave flow is on). */
export default async function ApprovalsPage() {
  const { user } = await requireUser({ permission: "leave.approveCrew", path: "/me/approvals" });
  const leaves = user.employeeId
    ? await db.leaveRequest.findMany({
        where: { status: "PENDING", employee: { supervisorId: user.employeeId } },
        include: { employee: { select: { firstName: true, lastName: true } }, leaveType: { select: { name: true } } },
        orderBy: { startDate: "asc" },
      })
    : [];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Crew approvals</h1>
        <p className="text-muted-foreground text-sm">Leave from people who report to you. After you approve, HR gives the final decision.</p>
      </div>
      <Card>
        <CardContent className="pt-6">
          {leaves.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nothing waiting for you.</p>
          ) : (
            <ul className="divide-y">
              {leaves.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <span>
                    {l.employee.lastName}, {l.employee.firstName} · {l.leaveType.name} · {formatManila(l.startDate.toISOString().slice(0, 10), "MMM d")} · {+l.days} day(s)
                  </span>
                  <SupervisorApproveButton leaveId={l.id} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
