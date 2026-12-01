import type { Metadata } from "next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { IncidentForm } from "@/modules/people/components/people-client";

export const metadata: Metadata = { title: "Report a safety issue" };

/** "YYYY-MM-DDTHH:mm" in Manila, for a datetime-local default. */
function manilaNowLocal() {
  return new Date(new Date().getTime() + 8 * 3600_000).toISOString().slice(0, 16);
}

export default async function MyIncidentsPage() {
  const { user } = await requireUser({ path: "/me/incidents" });
  const [jobs, mine] = await Promise.all([
    user.employeeId ? db.jobAssignment.findMany({ where: { employeeId: user.employeeId, jobOrder: { status: { in: ["PLANNED", "ONGOING", "ON_HOLD"] } } }, select: { jobOrder: { select: { id: true, number: true, title: true } } } }) : Promise.resolve([]),
    user.employeeId ? db.incidentReport.findMany({ where: { employeeId: user.employeeId }, orderBy: { occurredAt: "desc" }, take: 10 }) : Promise.resolve([]),
  ]);
  const now = manilaNowLocal();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Report a safety issue</h1>
        <p className="text-sm text-muted-foreground">An accident, an injury, or something that almost happened. Reporting near misses prevents the next accident.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>New report</CardTitle>
          <CardDescription>Goes straight to HR and Engineering.</CardDescription>
        </CardHeader>
        <CardContent>
          <IncidentForm jobs={jobs.map((j) => ({ id: j.jobOrder.id, label: `${j.jobOrder.number} · ${j.jobOrder.title}` }))} now={now} />
        </CardContent>
      </Card>
      {mine.length ? (
        <Card>
          <CardHeader>
            <CardTitle>My reports</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {mine.map((r) => (
                <li key={r.id} className="py-2">
                  <span className="font-medium">{r.kind === "INCIDENT" ? "Incident" : "Near miss"}</span> · {formatManila(r.occurredAt, "MMM d, h:mm a")}
                  <span className="block text-muted-foreground">{r.description.slice(0, 160)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
