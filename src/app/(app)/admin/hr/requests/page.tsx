import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { DecideRequestButtons } from "@/modules/hr/components/small-forms";

export const metadata: Metadata = { title: "Profile change requests" };

const LABEL: Record<string, string> = {
  address: "Address",
  mobile: "Mobile",
  personalEmail: "Personal email",
  emergencyContactName: "Emergency contact",
  emergencyContactRelation: "Relationship",
  emergencyContactPhone: "Emergency phone",
  bankName: "Bank",
  bankAccount: "Bank account",
};

export default async function RequestsPage() {
  await requireUser({ permission: "hr.manage", path: "/admin/hr/requests" });
  const reqs = await db.profileChangeRequest.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 50,
    include: {
      employee: { select: { id: true, firstName: true, lastName: true, employeeNo: true } },
    },
  });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Profile change requests</h1>
        <p className="text-sm text-muted-foreground">
          Employees ask to update contact or bank details here; changes apply when you approve.
        </p>
      </div>
      {reqs.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          No requests yet.
        </p>
      ) : null}
      {reqs.map((r) => (
        <Card key={r.id}>
          <CardContent className="flex flex-wrap items-start justify-between gap-4 py-5">
            <div className="space-y-2">
              <p className="font-medium">
                <Link href={`/admin/hr/employees/${r.employee.id}`} className="hover:underline">
                  {r.employee.lastName}, {r.employee.firstName}
                </Link>{" "}
                <span className="text-sm text-muted-foreground">
                  · {formatManila(r.createdAt, "MMM d, h:mm a")}
                </span>
              </p>
              <ul className="space-y-0.5 text-sm">
                {Object.entries(r.changes as Record<string, string>).map(([k, v]) => (
                  <li key={k}>
                    <span className="text-muted-foreground">{LABEL[k] ?? k}:</span>{" "}
                    {k === "bankAccount" ? "new number (encrypted)" : v}
                  </li>
                ))}
              </ul>
              {r.reason ? (
                <p className="text-sm text-muted-foreground italic">“{r.reason}”</p>
              ) : null}
            </div>
            {r.status === "PENDING" ? (
              <DecideRequestButtons requestId={r.id} />
            ) : (
              <StatusBadge status={r.status} />
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
