import { ClipboardCheck, Factory, FileText, HardHat, Inbox, PackageX } from "lucide-react";
import Link from "next/link";

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { requireUser } from "@/lib/auth/permissions";
import { formatManila } from "@/lib/dates";
import { AnnouncementFeed } from "@/modules/announcements/components/announcement-feed";
import { CalendarWidget } from "@/modules/calendar/components/calendar-widget";
import { DashboardHeader } from "@/modules/dashboard/components/page-header";
import {
  EmptyState,
  KpiCard,
  LeaveBalancesCard,
  NextPaydayCard,
} from "@/modules/dashboard/components/widgets";
import { getEngineeringSummary } from "@/modules/dashboard/queries";

function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
    >
      {children}
    </Link>
  );
}

export default async function EngineeringHome() {
  const { user } = await requireUser({ path: "/engineering" });
  const s = await getEngineeringSummary(user.id);
  return (
    <div className="space-y-6">
      <DashboardHeader name={user.name} subtitle="Inquiries, inspections, jobs and stock." />

      <section
        aria-label="Key figures"
        className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"
      >
        <KpiCard
          label="Unassigned inquiries"
          value={s.inbox.unassigned}
          tone={s.inbox.unassigned ? "warning" : "default"}
          href="/engineering/inbox?filter=unassigned"
        />
        <KpiCard
          label="Assigned to me"
          value={s.inbox.mine}
          href="/engineering/inbox?filter=mine"
        />
        <KpiCard
          label="Overdue first reply"
          value={s.inbox.overdue}
          tone={s.inbox.overdue ? "danger" : "default"}
          href="/engineering/inbox?filter=overdue"
        />
        <KpiCard label="Website leads today" value={s.leadsToday} href="/engineering/leads" />
        <KpiCard
          label="Quotations awaiting reply"
          value={s.quotationsSent}
          href="/engineering/quotations?status=SENT"
        />
        <KpiCard
          label="Low-stock items"
          value={s.lowStock.length}
          tone={s.lowStock.length ? "warning" : "default"}
          href="/engineering/inventory?filter=low"
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HardHat className="size-4" /> Job orders in progress
            </CardTitle>
            <CardAction>
              <CardLink href="/engineering/jobs">All jobs</CardLink>
            </CardAction>
          </CardHeader>
          <CardContent>
            {s.jobs.length === 0 ? (
              <EmptyState icon={HardHat} title="No ongoing job orders">
                Job orders arrive in Stage 10.
              </EmptyState>
            ) : (
              <ul className="space-y-4">
                {s.jobs.map((j) => (
                  <li key={j.id} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <Link
                        href={`/engineering/jobs/${j.id}`}
                        className="font-medium hover:underline"
                      >
                        {j.number} · {j.title}
                      </Link>
                      <span className="tabular-nums">{j.progressPct}%</span>
                    </div>
                    <Progress value={j.progressPct} aria-label={`${j.number} progress`} />
                    <p className="text-xs text-muted-foreground">
                      {j.customer.name} · {j.siteAddress}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ClipboardCheck className="size-4" /> Inspections this week
            </CardTitle>
            <CardAction>
              <CardLink href="/engineering/inspections">All</CardLink>
            </CardAction>
          </CardHeader>
          <CardContent>
            {s.inspections.length === 0 ? (
              <EmptyState icon={ClipboardCheck} title="No inspections scheduled" />
            ) : (
              <ul className="space-y-2 text-sm">
                {s.inspections.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2">
                    <span className="truncate">{i.customer.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {i.scheduledAt ? formatManila(i.scheduledAt, "EEE MMM d, h:mm a") : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PackageX className="size-4" /> Low stock
            </CardTitle>
            <CardAction>
              <CardLink href="/engineering/inventory">Inventory</CardLink>
            </CardAction>
          </CardHeader>
          <CardContent>
            {s.lowStock.length === 0 ? (
              <EmptyState title="Everything is above its reorder point" />
            ) : (
              <ul className="space-y-2 text-sm">
                {s.lowStock.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2">
                    <span className="truncate">{i.name}</span>
                    <span className="shrink-0 text-warning tabular-nums">
                      {i.qty} / {i.reorder} {i.unit}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Factory className="size-4" /> Production today
            </CardTitle>
            <CardAction>
              <CardLink href="/engineering/production">Production</CardLink>
            </CardAction>
          </CardHeader>
          <CardContent>
            {s.batchesToday.length === 0 ? (
              <EmptyState title="No batches planned today" />
            ) : (
              <ul className="space-y-2 text-sm">
                {s.batchesToday.map((b) => (
                  <li key={b.id} className="flex justify-between gap-2">
                    <span>
                      {b.batchNo} · {b.product.name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {b.status.toLowerCase().replace("_", " ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Inbox className="size-4" /> Inbox
            </CardTitle>
            <CardDescription>
              Website forms, email, WhatsApp, Messenger and Viber in one place.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <CardLink href="/engineering/inbox">Open the inbox</CardLink>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <FileText className="size-3.5" /> Channels connect in Stage 9.
            </span>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <AnnouncementFeed user={user} />
        </div>
        <div className="space-y-6">
          <CalendarWidget user={user} />
          <NextPaydayCard />
          <LeaveBalancesCard employeeId={user.employeeId} />
        </div>
      </div>
    </div>
  );
}
