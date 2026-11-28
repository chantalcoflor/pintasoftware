import { CalendarClock, Users, Wallet } from "lucide-react";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { diffDays, formatManila, toManilaYmd } from "@/lib/dates";
import { AnnouncementComposerCard } from "@/modules/announcements/components/announcement-composer-card";
import { AnnouncementFeed } from "@/modules/announcements/components/announcement-feed";
import { CalendarWidget } from "@/modules/calendar/components/calendar-widget";
import { HeadcountChart } from "@/modules/dashboard/components/headcount-chart";
import { DashboardHeader } from "@/modules/dashboard/components/page-header";
import { PendingLeavesTable } from "@/modules/dashboard/components/pending-leaves";
import {
  CelebrationsCard,
  EmptyState,
  KpiCard,
  LeaveBalancesCard,
} from "@/modules/dashboard/components/widgets";
import {
  getAdminKpis,
  getHeadcountByDepartment,
  getPendingLeaves,
  getTurnoverThisYear,
} from "@/modules/dashboard/queries";

export default async function AdminHome() {
  const { user } = await requireUser({ path: "/admin" });
  const today = toManilaYmd();
  const [kpis, leaves, headcount, turnover, probation] = await Promise.all([
    getAdminKpis(),
    getPendingLeaves(),
    getHeadcountByDepartment(),
    getTurnoverThisYear(),
    db.employee.findMany({
      where: { deletedAt: null, status: "PROBATIONARY" },
      orderBy: { probationEndDate: "asc" },
      take: 5,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        probationEndDate: true,
        position: { select: { title: true } },
      },
    }),
  ]);
  const { cutoff, status } = kpis.payday;
  const a = kpis.attendance;

  return (
    <div className="space-y-6">
      <DashboardHeader
        name={user.name}
        subtitle="HR, payroll and accounting at a glance."
        actions={
          <Button variant="outline" render={<Link href="/admin/hr/employees/new" />}>
            <Users data-icon="inline-start" /> Add employee
          </Button>
        }
      />

      <section
        aria-label="Key figures"
        className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
      >
        <KpiCard
          label="Headcount"
          value={kpis.regular + kpis.probationary}
          hint={`${kpis.regular} regular · ${kpis.probationary} probationary`}
          href="/admin/hr/employees"
        />
        <KpiCard
          label="Pending leave"
          value={kpis.pendingLeaves}
          tone={kpis.pendingLeaves ? "warning" : "default"}
          hint="Waiting for your decision"
          href="#pending-leave"
        />
        <KpiCard
          label="Probation due ≤ 30 days"
          value={kpis.probationDue}
          tone={kpis.probationDue ? "warning" : "default"}
          hint="Evaluate before the end date"
          href="/admin/hr/employees?tab=probationary"
        />
        <KpiCard
          label="Next pay date"
          value={formatManila(cutoff.payDate, "MMM d")}
          hint={
            <>
              Cut-off {cutoff.period} · <StatusBadge status={status} className="ml-0.5" />
            </>
          }
          href="/admin/payroll"
        />
        <KpiCard
          label="Attendance today"
          value={`${a.present} in`}
          hint={`${a.late} late · ${a.absent} absent · ${a.onLeave} on leave`}
          href="/admin/attendance"
        />
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card id="pending-leave" className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Pending leave requests</CardTitle>
            <CardDescription>
              Approve or deny here. Click a row to see the employee&apos;s history and who else is
              off.
            </CardDescription>
            <CardAction>
              <Link
                href="/admin/leave"
                className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
              >
                All leave
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <PendingLeavesTable leaves={leaves} />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wallet className="size-4" /> Payroll
              </CardTitle>
              <CardDescription>
                {cutoff.code} · {formatManila(cutoff.start, "MMM d")} –{" "}
                {formatManila(cutoff.end, "MMM d")}
              </CardDescription>
              <CardAction>
                <StatusBadge status={status} />
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-4">
              <ol className="grid grid-cols-4 gap-1 text-center text-[11px]">
                {["OPEN", "COMPUTED", "APPROVED", "PAID"].map((s, i, all) => {
                  const done = all.indexOf(status) >= i;
                  return (
                    <li key={s} className="space-y-1">
                      <div className={`h-1.5 rounded-full ${done ? "bg-primary" : "bg-muted"}`} />
                      <span className={done ? "font-medium" : "text-muted-foreground"}>
                        {s.charAt(0) + s.slice(1).toLowerCase()}
                      </span>
                    </li>
                  );
                })}
              </ol>
              <p className="text-sm text-muted-foreground">
                Pay date {formatManila(cutoff.payDate, "EEE, MMM d")} (
                {diffDays(today, cutoff.payDate)} days).
              </p>
              <Button className="w-full" render={<Link href="/admin/payroll" />}>
                Go to payroll run
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="size-4" /> Probation
              </CardTitle>
              <CardDescription>
                Probation can&apos;t exceed six months (Labor Code Art. 296).
              </CardDescription>
            </CardHeader>
            <CardContent>
              {probation.length === 0 ? (
                <EmptyState title="No probationary employees" />
              ) : (
                <ul className="space-y-2 text-sm">
                  {probation.map((p) => {
                    const end = p.probationEndDate?.toISOString().slice(0, 10);
                    const left = end ? diffDays(today, end) : null;
                    return (
                      <li key={p.id} className="flex items-center justify-between gap-2">
                        <Link href={`/admin/hr/employees/${p.id}`} className="hover:underline">
                          {p.firstName} {p.lastName}
                          <span className="text-muted-foreground">
                            {" "}
                            · {p.position?.title ?? "—"}
                          </span>
                        </Link>
                        <span
                          className={`text-xs font-medium ${left !== null && left < 0 ? "text-danger" : left !== null && left <= 30 ? "text-warning" : "text-muted-foreground"}`}
                        >
                          {left === null
                            ? "—"
                            : left < 0
                              ? "Overdue: regular by law"
                              : `${left} days left`}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <AnnouncementComposerCard user={user} />
          <AnnouncementFeed user={user} />
        </div>
        <div className="space-y-6">
          <CalendarWidget user={user} />
          <LeaveBalancesCard employeeId={user.employeeId} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Headcount by department</CardTitle>
            <CardDescription>
              Turnover this year: {turnover.ratePct}% ({turnover.separated} separated)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <HeadcountChart data={headcount} />
          </CardContent>
        </Card>
        <CelebrationsCard />
      </div>
    </div>
  );
}
