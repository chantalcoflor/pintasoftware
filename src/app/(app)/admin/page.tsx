import { ArrowRight, CalendarClock, ShieldAlert, UserPlus, Wallet } from "lucide-react";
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
import { AnnouncementFeed } from "@/modules/announcements/components/announcement-feed";
import { PostAnnouncementButton } from "@/modules/announcements/components/post-announcement-button";
import { CompanyCalendar } from "@/modules/calendar/components/company-calendar";
import { HeadcountChart } from "@/modules/dashboard/components/headcount-chart";
import { DashboardHeader } from "@/modules/dashboard/components/page-header";
import { PendingLeavesTable } from "@/modules/dashboard/components/pending-leaves";
import { TaskList } from "@/modules/dashboard/components/task-list";
import { OpenQuestionsList } from "@/modules/payroll/components/open-questions-card";
import { OPEN_QUESTIONS_KEY, PAYROLL_OPEN_QUESTIONS } from "@/modules/payroll/open-questions";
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

function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1 text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
    >
      {children} <ArrowRight className="size-3.5" />
    </Link>
  );
}

export default async function AdminHome() {
  const { user } = await requireUser({ permission: "hr.manage", path: "/admin" });
  const today = toManilaYmd();
  const resolved = ((await db.setting.findUnique({ where: { key: OPEN_QUESTIONS_KEY } }))?.value as string[] | undefined) ?? [];
  const openQuestions = PAYROLL_OPEN_QUESTIONS.filter((q) => !resolved.includes(q.id));
  const [kpis, leaves, headcount, turnover, probation, tasks] = await Promise.all([
    getAdminKpis(),
    getPendingLeaves(),
    getHeadcountByDepartment(),
    getTurnoverThisYear(),
    db.employee.findMany({
      where: { deletedAt: null, status: "PROBATIONARY" },
      orderBy: { probationEndDate: "asc" },
      take: 4,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        probationEndDate: true,
        position: { select: { title: true } },
      },
    }),
    db.activity.findMany({
      where: { type: "TASK", roleKey: "ADMIN", doneAt: null },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
  ]);
  const { cutoff, status } = kpis.payday;
  const a = kpis.attendance;
  const steps = ["OPEN", "COMPUTED", "APPROVED", "PAID"];

  return (
    <div className="space-y-6">
      <DashboardHeader
        name={user.name}
        subtitle="HR, payroll and the company calendar at a glance."
        actions={
          <>
            <PostAnnouncementButton user={user} />
            <Button render={<Link href="/admin/hr/employees/new" />}>
              <UserPlus data-icon="inline-start" /> Add employee
            </Button>
          </>
        }
      />

      <section
        aria-label="Key figures"
        className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
      >
        <KpiCard
          label="Headcount"
          value={kpis.headcount}
          hint={`${kpis.regular} regular · ${kpis.probationary} probationary${kpis.onHold ? ` · ${kpis.onHold} on hold` : ""}`}
          href="/admin/hr/employees"
        />
        <KpiCard
          label="Pending leave"
          value={kpis.pendingLeaves}
          tone={kpis.pendingLeaves ? "warning" : "default"}
          hint="Waiting for your decision"
          href="#approvals"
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
          hint={`Cut-off ${cutoff.period} · ${status.toLowerCase()}`}
          href="/admin/payroll"
        />
        <KpiCard
          label="Attendance today"
          value={`${a.present} in`}
          hint={`${a.late} late · ${a.absent} absent · ${a.onLeave} on leave`}
          href="/admin/attendance"
        />
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Company calendar</CardTitle>
            <CardDescription>
              You can add and edit events for every department. Holidays, paydays, approved leave
              and jobs appear automatically.
            </CardDescription>
            <CardAction>
              <CardLink href="/calendar">Full calendar</CardLink>
            </CardAction>
          </CardHeader>
          <CardContent>
            <CompanyCalendar user={user} compact />
          </CardContent>
        </Card>

        <div className="space-y-6">
          {tasks.length ? (
            <Card>
              <CardHeader>
                <CardTitle>To do</CardTitle>
                <CardDescription>
                  {tasks.length} open item{tasks.length === 1 ? "" : "s"} from setup and data checks
                </CardDescription>
              </CardHeader>
              <CardContent className="max-h-[320px] overflow-y-auto">
                <TaskList
                  tasks={tasks.map((t) => ({
                    id: t.id,
                    title: t.title,
                    body: t.body,
                    href:
                      t.entity === "Employee" && t.entityId !== "all"
                        ? `/admin/hr/employees/${t.entityId}`
                        : t.entity === "Employee"
                          ? "/admin/hr/employees"
                          : null,
                  }))}
                />
              </CardContent>
            </Card>
          ) : null}
          <Card id="approvals">
            <CardHeader>
              <CardTitle>Needs your approval</CardTitle>
              <CardDescription>
                {leaves.length
                  ? `${leaves.length} leave request${leaves.length === 1 ? "" : "s"}`
                  : "Nothing waiting"}
              </CardDescription>
              <CardAction>
                <CardLink href="/admin/leave">All leave</CardLink>
              </CardAction>
            </CardHeader>
            <CardContent className="max-h-[420px] overflow-y-auto">
              <PendingLeavesTable leaves={leaves} compact />
            </CardContent>
          </Card>

          {openQuestions.length ? (
            <Card id="payroll-questions">
              <CardHeader>
                <CardTitle>Payroll decisions to make</CardTitle>
                <CardDescription>
                  {openQuestions.length} open. Tick each one when CPPMI has decided; details in Payroll settings.
                </CardDescription>
              </CardHeader>
              <CardContent className="max-h-[320px] overflow-y-auto">
                <OpenQuestionsList items={openQuestions.map((q) => ({ id: q.id, text: q.text }))} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wallet className="size-4" /> Payroll · {cutoff.code}
              </CardTitle>
              <CardDescription>
                {formatManila(cutoff.start, "MMM d")} – {formatManila(cutoff.end, "MMM d")} · pay{" "}
                {formatManila(cutoff.payDate, "EEE, MMM d")} ({diffDays(today, cutoff.payDate)}{" "}
                days)
              </CardDescription>
              <CardAction>
                <StatusBadge status={status} />
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-4">
              <ol className="grid grid-cols-4 gap-1 text-center text-[11px]">
                {steps.map((s, i) => {
                  const done = steps.indexOf(status) >= i;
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
              <Button
                className="w-full"
                variant="secondary"
                render={<Link href="/admin/payroll" />}
              >
                Go to payroll run
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="size-4" /> Probation
              </CardTitle>
              <CardAction>
                <CardLink href="/admin/hr/employees?tab=probationary">All</CardLink>
              </CardAction>
            </CardHeader>
            <CardContent>
              {probation.length === 0 ? (
                <EmptyState title="No probationary employees" />
              ) : (
                <ul className="space-y-2.5 text-sm">
                  {probation.map((p) => {
                    const end = p.probationEndDate?.toISOString().slice(0, 10);
                    const left = end ? diffDays(today, end) : null;
                    return (
                      <li key={p.id} className="flex items-center justify-between gap-2">
                        <Link
                          href={`/admin/hr/employees/${p.id}?tab=evaluations`}
                          className="min-w-0 hover:underline"
                        >
                          <span className="block truncate">
                            {p.firstName} {p.lastName}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {p.position?.title ?? "—"}
                          </span>
                        </Link>
                        {left !== null && left < 0 ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-danger">
                            <ShieldAlert className="size-3.5" /> Regular by law
                          </span>
                        ) : (
                          <span
                            className={`shrink-0 text-xs font-medium ${left !== null && left <= 30 ? "text-warning" : "text-muted-foreground"}`}
                          >
                            {left === null ? "—" : `${left} days left`}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <AnnouncementFeed user={user} />
        <div className="space-y-6">
          <CelebrationsCard />
          <LeaveBalancesCard employeeId={user.employeeId} />
        </div>
      </div>

      <Card>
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
    </div>
  );
}
