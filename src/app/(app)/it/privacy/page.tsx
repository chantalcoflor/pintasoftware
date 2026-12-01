import type { Metadata } from "next";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { HandleRequest, NewRequestForm } from "@/modules/it/components/it-client";

export const metadata: Metadata = { title: "Data privacy" };

const KIND: Record<string, string> = { EXPORT: "Copy of data", CORRECTION: "Correction", ANONYMIZE: "Erase / anonymize" };

export default async function PrivacyPage() {
  await requireUser({ permission: "it.settings", path: "/it/privacy" });
  const [requests, employees, customers] = await Promise.all([
    db.dataSubjectRequest.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    db.employee.findMany({ orderBy: { lastName: "asc" }, select: { id: true, employeeNo: true, firstName: true, lastName: true } }),
    db.customer.findMany({ where: { deletedAt: null, mergedIntoId: null }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 1000 }),
  ]);
  const name = new Map([...employees.map((e) => [e.id, `${e.lastName}, ${e.firstName}`] as const), ...customers.map((c) => [c.id, c.name] as const)]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Data privacy</h1>
        <p className="text-sm text-muted-foreground">Requests under the Data Privacy Act (RA 10173): a copy of someone&apos;s data, corrections, and erasing a customer after retention. Every step is logged.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Log a request</CardTitle>
          <CardDescription>Record it the day it arrives; respond within the period your privacy notice states [CONFIRM].</CardDescription>
        </CardHeader>
        <CardContent>
          <NewRequestForm employees={employees.map((e) => ({ id: e.id, label: `${e.lastName}, ${e.firstName}${e.employeeNo ? ` (${e.employeeNo})` : ""}` }))} customers={customers.map((c) => ({ id: c.id, label: c.name }))} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Request log</CardTitle>
        </CardHeader>
        <CardContent>
          {requests.length ? (
            <ul className="divide-y">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <span>
                    <span className="font-medium">
                      {KIND[r.kind] ?? r.kind} · {r.subjectType.toLowerCase()} {name.get(r.subjectId) ?? r.subjectId}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      received {formatManila(r.createdAt, "MMM d, yyyy")}
                      {r.handledAt ? ` · handled ${formatManila(r.handledAt, "MMM d, yyyy")}` : ""}
                      {r.details ? ` · ${r.details}` : ""}
                    </span>
                    {r.resultUploadId && r.subjectType === "Employee" ? <span className="block text-xs text-muted-foreground">Export sent to HR and the employee (it holds pay records).</span> : null}
                    {r.resultUploadId && r.subjectType === "Customer" ? (
                      <a className="text-xs underline underline-offset-2" href={`/api/files/${r.resultUploadId}?download`}>
                        Download export
                      </a>
                    ) : null}
                  </span>
                  {r.status === "PENDING" ? <HandleRequest id={r.id} kind={r.kind} /> : <StatusBadge status={r.status} />}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No requests yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
