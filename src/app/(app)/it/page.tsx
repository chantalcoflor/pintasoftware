import { CheckCircle2, CircleDashed, DatabaseBackup, ScrollText } from "lucide-react";
import Link from "next/link";

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { formatManila } from "@/lib/dates";
import { AnnouncementFeed } from "@/modules/announcements/components/announcement-feed";
import { CalendarWidget } from "@/modules/calendar/components/calendar-widget";
import { DashboardHeader } from "@/modules/dashboard/components/page-header";
import { KpiCard, LeaveBalancesCard, NextPaydayCard } from "@/modules/dashboard/components/widgets";
import { getItSummary } from "@/modules/dashboard/queries";

export default async function ItHome() {
  const { user } = await requireUser({ path: "/it" });
  const s = await getItSummary();
  return (
    <div className="space-y-6">
      <DashboardHeader name={user.name} subtitle="Accounts, integrations and system health." />

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard label="Active users" value={s.activeUsers} href="/it/users" />
        <KpiCard
          label="Locked accounts"
          value={s.locked}
          tone={s.locked ? "warning" : "default"}
          href="/it/users?filter=locked"
        />
        <KpiCard
          label="Failed logins (24 h)"
          value={s.failed24h}
          tone={s.failed24h > 10 ? "danger" : "default"}
          href="/it/audit?action=LOGIN_FAILED"
        />
        <KpiCard
          label="Outbox failures"
          value={s.outboxFailed}
          tone={s.outboxFailed ? "danger" : "default"}
          href="/it/health"
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Integration health</CardTitle>
            <CardDescription>
              Integrations stay hidden until their settings are filled in.
            </CardDescription>
            <CardAction>
              <Link
                href="/it/integrations"
                className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
              >
                Manage
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {s.integrations.map((i) => (
                <li key={i.name} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <span className="flex items-center gap-2">
                    {i.configured ? (
                      <CheckCircle2 className="size-4 text-success" />
                    ) : (
                      <CircleDashed className="size-4 text-muted-foreground" />
                    )}
                    {i.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {!i.configured
                      ? "Not set up"
                      : i.last
                        ? `Last activity ${formatManila(i.last, "MMM d, h:mm a")}`
                        : "No activity yet"}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DatabaseBackup className="size-4" /> Backups
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              {s.lastBackupAt
                ? `Last backup ${formatManila(new Date(s.lastBackupAt), "MMM d, h:mm a")}`
                : "No backup recorded yet."}
            </p>
            <p className="text-xs text-muted-foreground">
              Nightly backups and the restore runbook arrive in Stage 11.
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ScrollText className="size-4" /> Recent audit events
            </CardTitle>
            <CardAction>
              <Link
                href="/it/audit"
                className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
              >
                Audit log
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {s.recentAudit.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate">
                    <span className="font-mono text-xs">{a.action}</span> · {a.entity} ·{" "}
                    <span className="text-muted-foreground">{a.actor}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatManila(a.at, "MMM d, h:mm a")}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <div className="space-y-6">
          <CalendarWidget user={user} />
          <NextPaydayCard />
          <LeaveBalancesCard employeeId={user.employeeId} />
        </div>
      </div>
      <AnnouncementFeed user={user} />
    </div>
  );
}
