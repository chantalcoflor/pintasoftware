import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { KpiEditor, StartCycle } from "@/modules/people/components/people-client";
import { APPLICATOR_KPIS, GENERAL_KPIS, type KpiTemplate } from "@/modules/people/kpi";

export const metadata: Metadata = { title: "Performance" };

export default async function PerformancePage({ searchParams }: { searchParams: Promise<{ cycle?: string }> }) {
  await requireUser({ permission: "hr.manage", path: "/admin/hr/performance" });
  const cycles = (await db.performanceReview.findMany({ distinct: ["cycle"], select: { cycle: true }, orderBy: { createdAt: "desc" } })).map((c) => c.cycle);
  const cycle = (await searchParams).cycle ?? cycles[0];
  const [reviews, positions] = await Promise.all([
    cycle ? db.performanceReview.findMany({ where: { cycle }, include: { employee: { select: { firstName: true, lastName: true, employeeNo: true, position: { select: { title: true } } } } }, orderBy: { employee: { lastName: "asc" } } }) : Promise.resolve([]),
    db.position.findMany({ where: { isActive: true }, orderBy: { title: "asc" }, select: { id: true, title: true, kpis: true } }),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Performance</h1>
        <p className="text-sm text-muted-foreground">Annual reviews with KPIs per position and a 1–5 rating. Probationary staff are reviewed through their probation evaluations.</p>
      </div>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle>{cycle ?? "No review cycle yet"}</CardTitle>
            <CardDescription>{reviews.length ? `${reviews.filter((r) => r.completedAt).length} of ${reviews.length} complete · ${reviews.filter((r) => r.selfReview).length} self-reviews in` : "Start one when it's review season."}</CardDescription>
          </div>
          <StartCycle suggested={`${toManilaYmd().slice(0, 4)} annual`} />
        </CardHeader>
        <CardContent className="space-y-3">
          {cycles.length > 1 ? (
            <nav aria-label="Review cycles" className="flex flex-wrap gap-2">
              {cycles.map((c) => (
                <Link key={c} href={`?cycle=${encodeURIComponent(c)}`} aria-current={c === cycle ? "page" : undefined} className="rounded-full border px-3 py-1 text-sm aria-[current=page]:bg-muted">
                  {c}
                </Link>
              ))}
            </nav>
          ) : null}
          <ul className="divide-y">
            {reviews.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/hr/performance/${r.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 text-sm hover:bg-muted/50">
                  <span>
                    <span className="font-medium">
                      {r.employee.lastName}, {r.employee.firstName}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {r.employee.position?.title ?? "—"} · {r.selfReview ? "self-review in" : "no self-review yet"}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {r.rating ? <span className="font-semibold tabular-nums">{r.rating}/5</span> : null}
                    <StatusBadge status={r.completedAt ? "APPROVED" : "PENDING"} label={r.completedAt ? "Complete" : "Open"} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>KPI templates</CardTitle>
          <CardDescription>What each position is reviewed on. Applicator suggestions: m² per day, rework rate, safety incidents.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {positions.map((p) => {
            const current = (p.kpis as KpiTemplate[] | null) ?? (/applicator|painter|crew/i.test(p.title) ? APPLICATOR_KPIS : GENERAL_KPIS);
            return (
              <details key={p.id} className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-medium">
                  {p.title} {p.kpis ? "" : <span className="text-xs font-normal text-muted-foreground">(suggested, not saved)</span>}
                </summary>
                <div className="mt-3">
                  <KpiEditor positionId={p.id} title={p.title} initial={current} />
                </div>
              </details>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
