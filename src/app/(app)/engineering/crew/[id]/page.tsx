import { notFound } from "next/navigation";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { canViewEmployee, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

/** Crew member card for Engineering: contact and assignment info only (no pay, no IDs). */
export default async function CrewMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requireUser({
    permission: "hr.crewList",
    path: `/engineering/crew/${id}`,
  });
  if (!(await canViewEmployee(user, id))) notFound();
  const e = await db.employee.findFirst({
    where: { id, deletedAt: null },
    select: {
      firstName: true,
      lastName: true,
      employeeNo: true,
      mobile: true,
      status: true,
      position: { select: { title: true } },
      department: { select: { name: true } },
      jobAssignments: {
        include: { jobOrder: { select: { number: true, title: true, status: true } } },
        take: 10,
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!e) notFound();
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>
          {e.firstName} {e.lastName}
        </CardTitle>
        <CardDescription>
          <span className="font-mono">{e.employeeNo}</span> · {e.position?.title ?? "—"} ·{" "}
          {e.department.name}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>
          <StatusBadge status={e.status} />
        </p>
        <p>
          Mobile:{" "}
          {e.mobile ? (
            <a className="underline" href={`tel:${e.mobile}`}>
              {e.mobile}
            </a>
          ) : (
            "—"
          )}
        </p>
        <div>
          <p className="font-medium">Recent job orders</p>
          {e.jobAssignments.length === 0 ? (
            <p className="text-muted-foreground">None yet.</p>
          ) : (
            <ul>
              {e.jobAssignments.map((j) => (
                <li key={j.id}>
                  {j.jobOrder.number} · {j.jobOrder.title} · {j.role.toLowerCase()}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
