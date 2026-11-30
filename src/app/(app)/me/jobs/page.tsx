import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { NotLinked } from "@/components/common/not-linked";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";

export const metadata: Metadata = { title: "My jobs" };

export default async function MyJobsPage() {
  const { user } = await requireUser({ permission: "me.jobs", path: "/me/jobs" });
  if (!user.employeeId) return <NotLinked title="My jobs" />;
  const jobs = await db.jobOrder.findMany({
    where: { crew: { some: { employeeId: user.employeeId } }, status: { in: ["PLANNED", "ONGOING", "ON_HOLD"] } },
    orderBy: { startDate: "asc" },
    include: { crew: { where: { employeeId: user.employeeId }, select: { role: true } } },
  });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My jobs</h1>
        <p className="text-sm text-muted-foreground">Jobs you&apos;re assigned to. Send the daily report from the site.</p>
      </div>
      {jobs.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {jobs.map((j) => (
            <li key={j.id}>
              <Card>
                <CardContent className="space-y-1">
                  <Link href={`/me/jobs/${j.id}`} className="text-base font-semibold underline-offset-4 hover:underline">
                    {j.number} · {j.title}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {j.startDate ? formatManila(j.startDate, "EEE, MMM d") : "Date to follow"}
                    {j.endDate ? ` – ${formatManila(j.endDate, "MMM d")}` : ""} · {j.crew[0]?.role.toLowerCase()} · {j.progressPct}%
                  </p>
                  <a className="inline-flex min-h-11 items-center gap-1 text-sm underline-offset-4 hover:underline" href={`https://maps.google.com/?q=${encodeURIComponent(j.siteAddress)}`} target="_blank" rel="noreferrer">
                    {j.siteAddress} <ExternalLink className="size-3" aria-hidden />
                  </a>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">No jobs assigned right now.</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
