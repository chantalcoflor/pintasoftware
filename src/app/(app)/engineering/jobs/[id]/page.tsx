import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { ShareToChat } from "@/modules/chat/components/share-to-chat";
import { chatsForShare } from "@/modules/chat/service";
import { CompleteJob, CrewPicker, JobCostForm, JobStatusButtons } from "@/modules/ops/components/engineering-client";
import { PortalLink } from "@/modules/ops/components/portal-client";
import { DailyReportForm } from "@/modules/ops/components/stock-client";
import { JobCertifications } from "@/modules/people/components/people-client";
import { certLabel } from "@/modules/people/kpi";
import { jobCostSummary } from "@/modules/ops/service";

export const metadata: Metadata = { title: "Job order" };

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requireUser({ permission: "ops.view", path: `/engineering/jobs/${id}` });
  const j = await db.jobOrder.findUnique({
    where: { id },
    include: {
      customer: true,
      quotation: { select: { id: true, number: true } },
      crew: { include: { employee: { select: { firstName: true, lastName: true } } } },
      dailyReports: { orderBy: { date: "desc" } },
      costs: { orderBy: { date: "desc" } },
      warranty: true,
      invoices: { select: { number: true, status: true } },
    },
  });
  if (!j) notFound();
  const manage = can(user, "ops.manage") && j.status !== "DONE" && j.status !== "CANCELLED";
  const [people, truck, cost, reporters] = await Promise.all([
    db.employee.findMany({ where: { status: { in: ["REGULAR", "PROBATIONARY", "CONTRACTUAL", "PROJECT_BASED"] }, OR: [{ isApplicatorField: true }, { department: { name: { in: ["Operations", "Production"] } } }] }, orderBy: [{ lastName: "asc" }], select: { id: true, firstName: true, lastName: true, isApplicatorField: true } }),
    db.stockBalance.findMany({ where: { warehouse: { code: "TRUCK" }, qty: { gt: 0 } }, include: { stockItem: true } }),
    jobCostSummary(j.id),
    db.user.findMany({ where: { id: { in: j.dailyReports.map((r) => r.reportedById).filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true } }),
  ]);
  const who = new Map(reporters.map((r) => [r.id, r.name]));
  const today = toManilaYmd();
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            <Link href="/engineering/jobs" className="underline-offset-4 hover:underline">
              Job orders
            </Link>{" "}
            / {j.number}
          </p>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
            {j.number} · {j.title} <StatusBadge status={j.status === "DONE" ? "APPROVED" : j.status === "ON_HOLD" ? "PENDING" : j.status === "CANCELLED" ? "CANCELLED" : "COMPUTED"} label={j.status === "ON_HOLD" ? "On hold" : j.status.charAt(0) + j.status.slice(1).toLowerCase()} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {j.customer.name} · {j.startDate ? formatManila(j.startDate, "MMM d") : "unscheduled"}
            {j.endDate ? ` – ${formatManila(j.endDate, "MMM d, yyyy")}` : ""} · {j.progressPct}% done
            {j.quotation ? (
              <>
                {" · "}
                <Link className="underline-offset-4 hover:underline" href={`/engineering/quotations/${j.quotation.id}`}>
                  {j.quotation.number}
                </Link>
              </>
            ) : null}
          </p>
          <a className="inline-flex min-h-9 items-center gap-1 text-sm underline-offset-4 hover:underline" href={`https://maps.google.com/?q=${encodeURIComponent(j.siteAddress)}`} target="_blank" rel="noreferrer">
            {j.siteAddress} <ExternalLink className="size-3" aria-hidden />
          </a>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {manage ? <JobStatusButtons jobId={j.id} status={j.status} /> : null}
          {user.permissions.has("chat.use") ? <ShareToChat type="JobOrder" id={j.id} label={`${j.number} · ${j.title}`} chats={await chatsForShare(user.id)} /> : null}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Scope</CardTitle>
            </CardHeader>
            <CardContent className="text-sm whitespace-pre-wrap">{j.scope}</CardContent>
          </Card>
          {manage ? (
            <Card>
              <CardHeader>
                <CardTitle>Field report</CardTitle>
                <CardDescription>Applicators file this from their phones under My jobs; Engineering can file it here too. Materials come out of the truck/site stock.</CardDescription>
              </CardHeader>
              <CardContent>
                <DailyReportForm jobId={j.id} today={today} materials={truck.map((b) => ({ id: b.stockItemId, label: `${b.stockItem.name} (${Number(b.qty)} ${b.stockItem.unit} on truck)`, unit: b.stockItem.unit }))} />
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>Daily reports</CardTitle>
            </CardHeader>
            <CardContent>
              {j.dailyReports.length ? (
                <ul className="space-y-3">
                  {j.dailyReports.map((r) => {
                    const photos = (r.photos as Array<{ uploadId: string; kind: string }> | null) ?? [];
                    return (
                      <li key={r.id} className="rounded-lg border p-3 text-sm">
                        <p className="font-medium">
                          {formatManila(r.date, "EEE, MMM d")} · {r.progressPct}% · {r.weather ?? ""} · {r.reportedById ? who.get(r.reportedById) : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {((r.sqmDone as Array<{ coat: number; sqm: number }> | null) ?? []).map((s) => `coat ${s.coat}: ${s.sqm} m²`).join(" · ")}
                        </p>
                        {r.issues ? <p className="text-warning">Issue: {r.issues}</p> : null}
                        {photos.length ? (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {photos.map((p) => (
                              // eslint-disable-next-line @next/next/no-img-element -- private, permission-checked file
                              <img key={p.uploadId} src={`/api/files/${p.uploadId}`} alt={`${p.kind.toLowerCase()} photo`} className="size-20 rounded border object-cover" loading="lazy" />
                            ))}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No reports yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Customer link</CardTitle>
              <CardDescription>
                The customer sees the schedule, progress and photos and signs off, without logging in.
                {j.clientSignedOffAt ? ` Signed off by ${j.clientSignedOffName} on ${formatManila(j.clientSignedOffAt, "MMM d, yyyy")}.` : ""}
              </CardDescription>
            </CardHeader>
            {can(user, "ops.manage") ? (
              <CardContent>
                <PortalLink jobId={j.id} active={Boolean(j.portalTokenHash)} />
              </CardContent>
            ) : null}
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Required certificates</CardTitle>
              <CardDescription>Crew without them (or with expired ones) can&apos;t be assigned.</CardDescription>
            </CardHeader>
            <CardContent>
              {manage ? <JobCertifications jobId={j.id} current={j.requiredCertifications} /> : <p className="text-sm">{j.requiredCertifications.map(certLabel).join(", ") || "None"}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Crew</CardTitle>
              <CardDescription>Warns when someone is on approved leave or on another job those days.</CardDescription>
            </CardHeader>
            <CardContent>
              {manage ? (
                <CrewPicker jobId={j.id} people={people.map((p) => ({ id: p.id, name: `${p.lastName}, ${p.firstName}`, field: p.isApplicatorField }))} current={j.crew.map((c) => ({ employeeId: c.employeeId, role: c.role }))} />
              ) : (
                <ul className="text-sm">
                  {j.crew.map((c) => (
                    <li key={c.id}>
                      {c.employee.lastName}, {c.employee.firstName} · {c.role.toLowerCase()}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Costing</CardTitle>
              <CardDescription>Materials at FIFO cost, crew hours from timesheets on job days × hourly rate, plus other costs.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span>Materials</span>
                <span className="tabular-nums">{formatPHP(cost.materialsCentavos)}</span>
              </div>
              <div className="flex justify-between">
                <span>Labor ({cost.labor.reduce((s, l) => s + l.hours, 0)} h)</span>
                <span className="tabular-nums">{formatPHP(cost.laborCentavos)}</span>
              </div>
              <div className="flex justify-between">
                <span>Other</span>
                <span className="tabular-nums">{formatPHP(cost.otherCentavos)}</span>
              </div>
              <div className="flex justify-between border-t pt-1 font-medium">
                <span>Total cost</span>
                <span className="tabular-nums">{formatPHP(cost.totalCostCentavos)}</span>
              </div>
              {j.contractCentavos !== null ? (
                <>
                  <div className="flex justify-between">
                    <span>Contract</span>
                    <span className="tabular-nums">{formatPHP(j.contractCentavos)}</span>
                  </div>
                  <div className={`flex justify-between font-semibold ${(cost.marginCentavos ?? 0) < 0 ? "text-danger" : "text-success"}`}>
                    <span>Margin {cost.marginBps !== null ? `(${(cost.marginBps / 100).toFixed(1)}%)` : ""}</span>
                    <span className="tabular-nums">{formatPHP(cost.marginCentavos ?? 0)}</span>
                  </div>
                </>
              ) : null}
              {j.costs.length ? (
                <ul className="border-t pt-1 text-xs text-muted-foreground">
                  {j.costs.map((c) => (
                    <li key={c.id}>
                      {c.description} · {formatPHP(c.amountCentavos)}
                    </li>
                  ))}
                </ul>
              ) : null}
              {manage ? <JobCostForm jobId={j.id} today={today} /> : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Completion</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {j.status === "DONE" ? (
                <>
                  <p>Completed {j.completedAt ? formatManila(j.completedAt, "MMM d, yyyy") : ""}.</p>
                  {j.warranty ? (
                    <p>
                      Warranty {j.warranty.years} year(s), until {formatManila(j.warranty.endDate, "MMM d, yyyy")} (reminder on the calendar 60 days before).
                    </p>
                  ) : null}
                  {j.invoices.map((i) => (
                    <p key={i.number}>
                      Invoice {i.number} · {i.status.toLowerCase().replace("_", " ")}
                    </p>
                  ))}
                </>
              ) : manage ? (
                <CompleteJob jobId={j.id} hasContract={j.contractCentavos !== null} />
              ) : (
                <p className="text-muted-foreground">Not completed yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
