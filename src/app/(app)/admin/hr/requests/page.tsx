import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { DecideSelfService } from "@/modules/me/components/me-client";
import { DecideRequestButtons } from "@/modules/hr/components/small-forms";

export const metadata: Metadata = { title: "Employee requests" };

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
  const self = await db.selfServiceRequest.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 50,
    include: { employee: { select: { id: true, firstName: true, lastName: true } } },
  });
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
        <h1 className="text-2xl font-semibold tracking-tight">Employee requests</h1>
        <p className="text-sm text-muted-foreground">
          Certificates, cash advances and profile updates that employees send from their phones.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Certificates and cash advances</CardTitle>
          <CardDescription>Approving a COE generates it into the 201 file; approving a cash advance adds it to the loan ledger, deducted each cut-off.</CardDescription>
        </CardHeader>
        <CardContent>
          {self.length ? (
            <ul className="divide-y">
              {self.map((r) => {
                const who = `${r.employee.lastName}, ${r.employee.firstName}`;
                const what = r.kind === "COE" ? "COE" : `cash advance ${formatPHP(r.amountCentavos ?? 0)} over ${r.instalments ?? 1} cut-off(s)`;
                return (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <span>
                      <Link href={`/admin/hr/employees/${r.employee.id}`} className="font-medium hover:underline">
                        {who}
                      </Link>{" "}
                      · {what}
                      <span className="block text-xs text-muted-foreground">
                        {formatManila(r.createdAt, "MMM d, h:mm a")} · {r.purpose}
                        {r.decisionNote ? ` · ${r.decisionNote}` : ""}
                      </span>
                    </span>
                    {r.status === "PENDING" ? <DecideSelfService id={r.id} label={`${who} ${r.kind === "COE" ? "COE" : "cash advance"}`} /> : <StatusBadge status={r.status} />}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">None yet.</p>
          )}
        </CardContent>
      </Card>
      <h2 className="text-lg font-semibold">Profile updates</h2>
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
