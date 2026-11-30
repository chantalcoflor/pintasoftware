import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { addDays, dayOfWeek, eachDay, formatManila, toManilaYmd } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Job orders" };

const COLS = ["PLANNED", "ONGOING", "ON_HOLD", "DONE"] as const;

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ view?: string; week?: string }> }) {
  const { user } = await requireUser({ permission: "ops.view", path: "/engineering/jobs" });
  const sp = await searchParams;
  const view = sp.view === "week" ? "week" : "board";
  const jobs = await db.jobOrder.findMany({
    where: { status: { not: "CANCELLED" } },
    orderBy: [{ startDate: "asc" }, { createdAt: "desc" }],
    take: 300,
    include: { customer: { select: { name: true } }, crew: { include: { employee: { select: { firstName: true, lastName: true } } } } },
  });
  const today = toManilaYmd();
  const monday = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : addDays(today, -((dayOfWeek(today) + 6) % 7));
  const days = eachDay(monday, addDays(monday, 5));
  const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Job orders</h1>
          <p className="text-sm text-muted-foreground">Crews, field reports, materials and costing. Each job is on the company calendar.</p>
        </div>
        {can(user, "ops.manage") ? (
          <Button render={<Link href="/engineering/jobs/new" />}>
            <Plus data-icon="inline-start" /> New job order
          </Button>
        ) : null}
      </div>
      <nav aria-label="Job views" className="flex gap-1 border-b">
        {(
          [
            ["board", "Board"],
            ["week", "Crew week"],
          ] as const
        ).map(([k, l]) => (
          <Link key={k} href={`?view=${k}`} aria-current={k === view ? "page" : undefined} className={cn("-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm", k === view ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {l}
          </Link>
        ))}
      </nav>
      {view === "board" ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {COLS.map((s) => {
            const col = jobs.filter((j) => j.status === s);
            return (
              <section key={s} aria-label={`${s.toLowerCase().replace("_", " ")} jobs`} className="space-y-2 rounded-xl bg-muted/40 p-2">
                <h2 className="px-1 text-sm font-semibold">
                  {s === "ON_HOLD" ? "On hold" : s.charAt(0) + s.slice(1).toLowerCase()} <span className="text-muted-foreground">{col.length}</span>
                </h2>
                <ul className="space-y-2">
                  {col.slice(0, 50).map((j) => (
                    <li key={j.id}>
                      <Link href={`/engineering/jobs/${j.id}`} className="block space-y-1 rounded-lg border bg-card p-2 text-sm hover:bg-muted/60">
                        <span className="font-medium">
                          {j.number} · {j.title}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {j.customer.name} · {j.startDate ? formatManila(j.startDate, "MMM d") : "unscheduled"}
                          {j.endDate && j.startDate && j.endDate > j.startDate ? ` – ${formatManila(j.endDate, "MMM d")}` : ""}
                        </span>
                        <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
                          <span className="block h-full bg-primary" style={{ width: `${j.progressPct}%` }} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Week of {formatManila(monday, "MMM d, yyyy")}</CardTitle>
              <CardDescription>Who is on which job each day (Monday to Saturday).</CardDescription>
            </div>
            <div className="flex gap-2 text-sm">
              <Link className="min-h-9 rounded-lg border px-3 py-1.5 hover:bg-muted" href={`?view=week&week=${addDays(monday, -7)}`}>
                ← Previous
              </Link>
              <Link className="min-h-9 rounded-lg border px-3 py-1.5 hover:bg-muted" href={`?view=week&week=${addDays(monday, 7)}`}>
                Next →
              </Link>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="p-1 text-left font-medium">Crew</th>
                  {days.map((d) => (
                    <th key={d} className={cn("p-1 text-left font-medium", d === today && "text-primary")}>
                      {formatManila(d, "EEE d")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...new Map(jobs.flatMap((j) => j.crew.map((c) => [c.employeeId, `${c.employee.lastName}, ${c.employee.firstName}`] as const))).entries()].map(([empId, name]) => (
                  <tr key={empId} className="border-t">
                    <th scope="row" className="p-1 text-left font-medium whitespace-nowrap">
                      {name}
                    </th>
                    {days.map((d) => {
                      const on = jobs.filter((j) => j.crew.some((c) => c.employeeId === empId) && ymd(j.startDate) && ymd(j.startDate)! <= d && (ymd(j.endDate) ?? ymd(j.startDate))! >= d);
                      return (
                        <td key={d} className="p-1 align-top">
                          {on.map((j) => (
                            <Link key={j.id} href={`/engineering/jobs/${j.id}`} className={cn("mb-0.5 block rounded px-1.5 py-0.5", on.length > 1 ? "bg-warning/20" : "bg-primary/15")}>
                              {j.number}
                            </Link>
                          ))}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
