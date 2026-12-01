import type { Metadata } from "next";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";

export const metadata: Metadata = { title: "Incidents and near misses" };

export default async function SafetyPage() {
  await requireUser({ permission: "safety.view", path: "/admin/hr/safety" });
  const reports = await db.incidentReport.findMany({ orderBy: { occurredAt: "desc" }, take: 200, include: { employee: { select: { firstName: true, lastName: true } } } });
  const jobs = new Map((await db.jobOrder.findMany({ where: { id: { in: reports.map((r) => r.jobOrderId).filter((x): x is string => Boolean(x)) } }, select: { id: true, number: true } })).map((j) => [j.id, j.number]));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Incidents and near misses</h1>
        <p className="text-sm text-muted-foreground">Reported from the field. Incidents also e-mail everyone who can see this page.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            {reports.filter((r) => r.kind === "INCIDENT").length} incidents · {reports.filter((r) => r.kind === "NEAR_MISS").length} near misses
          </CardTitle>
        </CardHeader>
        <CardContent>
          {reports.length ? (
            <ul className="divide-y">
              {reports.map((r) => (
                <li key={r.id} className="space-y-1 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={r.kind === "INCIDENT" ? "REJECTED" : "PENDING"} label={r.kind === "INCIDENT" ? "Incident" : "Near miss"} />
                    <span className="text-muted-foreground">
                      {formatManila(r.occurredAt, "MMM d, yyyy h:mm a")} · {r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : "—"}
                      {r.jobOrderId ? ` · ${jobs.get(r.jobOrderId) ?? ""}` : ""}
                    </span>
                  </div>
                  <p className="whitespace-pre-line">{r.description}</p>
                  {r.actions ? <p className="text-muted-foreground">Done right away: {r.actions}</p> : null}
                  {Array.isArray(r.photos) && r.photos.length ? (
                    <p className="flex flex-wrap gap-2">
                      {(r.photos as Array<{ uploadId: string }>).map((p, i) => (
                        <a key={p.uploadId} href={`/api/files/${p.uploadId}`} target="_blank" rel="noreferrer" className="underline">
                          Photo {i + 1}
                        </a>
                      ))}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing reported.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
