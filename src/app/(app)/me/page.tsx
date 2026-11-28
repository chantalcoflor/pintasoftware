import { HardHat, MapPin, Phone, ReceiptText } from "lucide-react";
import Link from "next/link";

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
import { formatManila } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { AnnouncementFeed } from "@/modules/announcements/components/announcement-feed";
import { CalendarWidget } from "@/modules/calendar/components/calendar-widget";
import { ClockCard } from "@/modules/dashboard/components/clock-card";
import { DashboardHeader } from "@/modules/dashboard/components/page-header";
import {
  EmptyState,
  LeaveBalancesCard,
  NextPaydayCard,
} from "@/modules/dashboard/components/widgets";
import { getMyDay } from "@/modules/dashboard/queries";

function to12(hhmm: string) {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export default async function MeHome() {
  const { user } = await requireUser({ path: "/me" });
  const day = await getMyDay(user.employeeId);
  const last = day?.punches.at(-1);
  const sched = day?.schedule;
  return (
    <div className="space-y-6">
      <DashboardHeader name={user.name} subtitle="Your day, your leave and your pay." />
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
              <HardHat className="size-4" /> Today&apos;s job
            </CardTitle>
            <CardAction>
              <Link
                href="/me/jobs"
                className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
              >
                My jobs
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            {!day?.jobs.length ? (
              <EmptyState icon={HardHat} title="No job assigned today">
                When you&apos;re assigned to a job order it shows here.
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
                    render={<Link href={`/me/payslips/${day.latestPayslip.id}`} />}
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
