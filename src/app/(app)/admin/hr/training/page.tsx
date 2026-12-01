import type { Metadata } from "next";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { DeleteTraining, TrainingForm } from "@/modules/people/components/people-client";
import { certLabel } from "@/modules/people/kpi";

export const metadata: Metadata = { title: "Training and certificates" };

export default async function TrainingPage() {
  const { user } = await requireUser({ permission: ["hr.manage", "safety.view"], path: "/admin/hr/training" });
  const canEdit = user.permissions.has("hr.manage");
  const today = new Date(`${toManilaYmd()}T00:00:00Z`);
  const soon = new Date(today.getTime() + 60 * 86_400_000);
  const [records, employees] = await Promise.all([
    db.trainingRecord.findMany({ orderBy: [{ expiresOn: "asc" }], include: { employee: { select: { firstName: true, lastName: true, isApplicatorField: true } } } }),
    db.employee.findMany({ where: { status: { notIn: ["RESIGNED", "TERMINATED", "RETIRED"] } }, orderBy: { lastName: "asc" }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Training and certificates</h1>
        <p className="text-sm text-muted-foreground">Safety certificates per employee. A job that requires one won&apos;t accept crew who lack it or whose certificate has expired.</p>
      </div>
      {canEdit ? (
        <Card>
          <CardHeader>
            <CardTitle>Record a certificate</CardTitle>
          </CardHeader>
          <CardContent>
            <TrainingForm employees={employees.map((e) => ({ id: e.id, label: `${e.lastName}, ${e.firstName}` }))} />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Certificates</CardTitle>
          <CardDescription>
            {records.filter((r) => r.expiresOn && r.expiresOn < today).length} expired · {records.filter((r) => r.expiresOn && r.expiresOn >= today && r.expiresOn <= soon).length} expiring in 60 days
          </CardDescription>
        </CardHeader>
        <CardContent>
          {records.length ? (
            <ul className="divide-y">
              {records.map((r) => {
                const expired = r.expiresOn && r.expiresOn < today;
                const expiring = !expired && r.expiresOn && r.expiresOn <= soon;
                const label = `${r.employee.lastName}, ${r.employee.firstName}: ${certLabel(r.certification)}`;
                return (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>
                      <span className="font-medium">{label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {r.title} · issued {formatManila(r.issuedOn)} · {r.expiresOn ? `expires ${formatManila(r.expiresOn)}` : "no expiry"}
                        {r.uploadId ? (
                          <>
                            {" · "}
                            <a href={`/api/files/${r.uploadId}`} target="_blank" rel="noreferrer" className="underline">
                              copy
                            </a>
                          </>
                        ) : null}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      {expired ? <StatusBadge status="REJECTED" label="Expired" /> : expiring ? <StatusBadge status="PENDING" label="Expiring" /> : <StatusBadge status="APPROVED" label="Valid" />}
                      {canEdit ? <DeleteTraining id={r.id} label={label} /> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No certificates recorded yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
