import { CalendarDays, FileText, HardHat, MapPin, Megaphone, Phone, ReceiptText, UserRound } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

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
import { formatManila, toManilaYmd } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { AnnouncementFeed } from "@/modules/announcements/components/announcement-feed";
import { listAnnouncements } from "@/modules/announcements/queries";
import { CalendarWidget } from "@/modules/calendar/components/calendar-widget";
import { ClockCard } from "@/modules/dashboard/components/clock-card";
import { DashboardHeader } from "@/modules/dashboard/components/page-header";
import {
  EmptyState,
  LeaveBalancesCard,
  NextPaydayCard,
} from "@/modules/dashboard/components/widgets";
import { getMyDay } from "@/modules/dashboard/queries";
import { PPE_ITEMS } from "@/modules/me/ppe";
import { PpeChecklist } from "@/modules/me/components/me-client";

function to12(hhmm: string) {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export default async function MeHome() {
  const { user } = await requireUser({ path: "/me" });
  const [day, t, toAck] = await Promise.all([getMyDay(user.employeeId), getTranslations("home"), listAnnouncements(user, { filter: "ack", limit: 5 })]);
  const today = toManilaYmd();
  const checks = user.employeeId && day?.jobs.length ? await db.ppeCheck.findMany({ where: { employeeId: user.employeeId, date: new Date(`${today}T00:00:00Z`), jobOrderId: { in: day.jobs.map((j) => j.id) } } }) : [];
  const last = day?.punches.at(-1);
  const sched = day?.schedule;
  return (
    <div className="space-y-6">
      <DashboardHeader name={user.name} subtitle={t("subtitle")} />
      <nav aria-label="Shortcuts" className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
        {(
          [
            ["/calendar", t("calendar"), CalendarDays],
            ["/me/requests", t("requests"), FileText],
            ["/me/profile", t("profile"), UserRound],
          ] as const
        ).map(([href, label, Icon]) => (
          <Link key={href} href={href} className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border bg-card px-3 py-2 text-xs font-medium hover:bg-muted sm:min-h-11 sm:flex-row sm:text-sm">
            <Icon className="size-5 sm:size-4" aria-hidden /> {label}
          </Link>
        ))}
      </nav>
      {toAck.length ? (
        <Card className="border-warning/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Megaphone className="size-4" aria-hidden /> {t("toAcknowledge")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1">
              {toAck.map((a) => (
                <li key={a.id}>
                  <Link href={`/announcements/${a.id}`} className="flex min-h-11 items-center font-medium underline-offset-4 hover:underline">
                    {a.title}
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
      {user.permissions.has("me.attendance") ? (
        <ClockCard
          clockedIn={day?.clockedIn ?? false}
          lastPunch={last ? { type: last.type, at: last.at.toISOString(), site: last.site } : null}
          schedule={
            sched ? `Today's shift ${to12(sched.startTime)} – ${to12(sched.endTime)}` : null
          }
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HardHat className="size-4" /> {t("todaysJob")}
            </CardTitle>
            <CardAction>
              <Link
                href="/me/jobs"
                className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
              >
                {t("myJobs")}
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            {!day?.jobs.length ? (
              <EmptyState icon={HardHat} title={t("noJob")}>
                {t("noJobBody")}
              </EmptyState>
            ) : (
              <div className="space-y-5">
                {day.jobs.map((j) => (
                  <div key={j.id} className="space-y-2">
                    <p className="font-medium">
                      {j.number} · {j.title}
                    </p>
                    <p className="text-sm text-muted-foreground">{j.customer}</p>
                    <a
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(j.address)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <MapPin className="size-4" /> {j.address}
                    </a>
                    <p className="rounded-lg bg-muted p-3 text-sm whitespace-pre-line">{j.scope}</p>
                    <ul className="flex flex-wrap gap-2 text-xs">
                      {j.crew.map((c) => (
                        <li key={c.name} className="rounded-full bg-muted px-2.5 py-1">
                          {c.name} · {c.role.toLowerCase()}
                          {c.role === "LEAD" && c.mobile ? (
                            <a
                              href={`tel:${c.mobile}`}
                              className="ml-1 inline-flex items-center gap-0.5 text-orange-700 dark:text-orange-400"
                            >
                              <Phone className="size-3" /> Call
                            </a>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    {(() => {
                      const c = checks.find((x) => x.jobOrderId === j.id);
                      return c && PPE_ITEMS.every((i) => c.items.includes(i)) ? (
                        <p className="text-sm font-medium text-success">{t("ppeDone", { time: formatManila(c.updatedAt, "h:mm a") })}</p>
                      ) : (
                        <PpeChecklist jobId={j.id} items={[...PPE_ITEMS]} done={c?.items ?? []} />
                      );
                    })()}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ReceiptText className="size-4" /> Latest payslip
              </CardTitle>
              {day?.latestPayslip ? (
                <CardDescription>
                  {day.latestPayslip.code} · paid {formatManila(day.latestPayslip.payDate)}
                </CardDescription>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3">
              {day?.latestPayslip ? (
                <>
                  <p className="text-3xl font-bold tabular-nums">
                    {formatPHP(day.latestPayslip.net)}
                  </p>
                  <Button
                    variant="outline"
                    className="w-full"
                    render={<Link href="/me/payslips" />}
                  >
                    View payslip
                  </Button>
                </>
              ) : (
                <EmptyState icon={ReceiptText} title="No payslips yet">
                  They appear here after payroll is approved.
                </EmptyState>
              )}
            </CardContent>
          </Card>
          <NextPaydayCard />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <AnnouncementFeed user={user} />
        </div>
        <div className="space-y-6">
          <LeaveBalancesCard employeeId={user.employeeId} />
          <CalendarWidget user={user} />
        </div>
      </div>
    </div>
  );
}
