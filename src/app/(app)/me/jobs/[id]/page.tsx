import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { DailyReportForm } from "@/modules/ops/components/stock-client";

export const metadata: Metadata = { title: "Job" };

export default async function MyJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requireUser({ permission: "me.jobs", path: `/me/jobs/${id}` });
  if (!user.employeeId) notFound();
  const j = await db.jobOrder.findFirst({
    where: { id, crew: { some: { employeeId: user.employeeId } } },
    include: { crew: { include: { employee: { select: { firstName: true, lastName: true } } } }, dailyReports: { where: { reportedById: user.id }, orderBy: { date: "desc" }, take: 10 } },
  });
  if (!j) notFound();
  const truck = await db.stockBalance.findMany({ where: { warehouse: { code: "TRUCK" }, qty: { gt: 0 } }, include: { stockItem: true } });
  const open = j.status === "PLANNED" || j.status === "ONGOING";
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link href="/me/jobs" className="underline-offset-4 hover:underline">
            My jobs
          </Link>{" "}
          / {j.number}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {j.number} · {j.title}
        </h1>
        <p className="text-sm text-muted-foreground">
          {j.siteAddress} · crew: {j.crew.map((c) => `${c.employee.firstName} ${c.employee.lastName}`).join(", ")}
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Scope</CardTitle>
        </CardHeader>
        <CardContent className="text-sm whitespace-pre-wrap">{j.scope}</CardContent>
      </Card>
      {open ? (
        <Card>
          <CardHeader>
            <CardTitle>Today&apos;s report</CardTitle>
          </CardHeader>
          <CardContent>
            <DailyReportForm jobId={j.id} today={toManilaYmd()} materials={truck.map((b) => ({ id: b.stockItemId, label: `${b.stockItem.name} (${Number(b.qty)} ${b.stockItem.unit})`, unit: b.stockItem.unit }))} />
          </CardContent>
        </Card>
      ) : (
        <p className="text-sm text-muted-foreground">This job is {j.status.toLowerCase().replace("_", " ")}; reports are closed.</p>
      )}
      {j.dailyReports.length ? (
        <Card>
          <CardHeader>
            <CardTitle>My reports</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {j.dailyReports.map((r) => (
                <li key={r.id}>
                  {formatManila(r.date, "EEE, MMM d")} · {r.progressPct}%{r.issues ? ` · issue: ${r.issues}` : ""}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
