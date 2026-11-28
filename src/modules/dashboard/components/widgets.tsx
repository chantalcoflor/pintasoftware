import { Cake, CalendarHeart, PartyPopper, Wallet } from "lucide-react";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { diffDays, formatManila, toManilaYmd } from "@/lib/dates";
import { cn } from "@/lib/utils";

import { getCelebrations, getLeaveBalances, getNextPayday } from "../queries";

export function KpiCard({
  label,
  value,
  hint,
  href,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  href?: string;
  tone?: "default" | "warning" | "danger" | "success";
}) {
  const body = (
    <Card className={cn("h-full gap-1 py-4 transition-colors", href && "hover:border-ink-300")}>
      <CardContent className="space-y-1 px-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p
          className={cn(
            "text-2xl font-bold tabular-nums",
            tone === "warning" && "text-warning",
            tone === "danger" && "text-danger",
            tone === "success" && "text-success",
          )}
        >
          {value}
        </p>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
  return href ? (
    <Link
      href={href}
      className="rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {body}
    </Link>
  ) : (
    body
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
}: {
  icon?: React.ElementType;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-6 text-center">
      {Icon ? <Icon className="mb-1 size-5 text-muted-foreground" /> : null}
      <p className="text-sm font-medium">{title}</p>
      {children ? <div className="text-xs text-muted-foreground">{children}</div> : null}
    </div>
  );
}

export async function LeaveBalancesCard({
  employeeId,
  showFileButton = true,
}: {
  employeeId: string | null;
  showFileButton?: boolean;
}) {
  const balances = (await getLeaveBalances(employeeId)).filter((b) => b.entitled > 0 || b.used > 0);
  return (
    <Card>
      <CardHeader>
        <CardTitle>My leave balances</CardTitle>
        <CardDescription>{new Date().getFullYear()} · days available</CardDescription>
        {showFileButton ? (
          <CardAction>
            <Link
              href="/me/leave/new"
              className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
            >
              File leave
            </Link>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {balances.length === 0 ? (
          <EmptyState title="No leave balances yet">
            HR sets these up when your record is complete.
          </EmptyState>
        ) : (
          balances.map((b) => (
            <div key={b.code} className="space-y-1">
              <div className="flex items-baseline justify-between text-sm">
                <span>{b.name}</span>
                <span className="tabular-nums">
                  <strong>{b.available}</strong>
                  <span className="text-muted-foreground"> / {b.entitled}</span>
                </span>
              </div>
              <Progress
                value={b.entitled ? (b.available / b.entitled) * 100 : 0}
                aria-label={`${b.name} remaining`}
              />
              {b.pending > 0 ? (
                <p className="text-xs text-warning">{b.pending} pending approval</p>
              ) : null}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

export async function NextPaydayCard() {
  const { cutoff, status } = await getNextPayday();
  const days = diffDays(toManilaYmd(), cutoff.payDate);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Wallet className="size-4" /> Next payday
        </CardTitle>
        <CardAction>
          <StatusBadge status={status} />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-1">
        <p className="text-2xl font-bold">{formatManila(cutoff.payDate, "EEE, MMM d")}</p>
        <p className="text-sm text-muted-foreground">
          {days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`} · cut-off{" "}
          {cutoff.period === "A" ? "A" : "B"} ({formatManila(cutoff.start, "MMM d")} –{" "}
          {formatManila(cutoff.end, "MMM d")})
        </p>
      </CardContent>
    </Card>
  );
}

export async function CelebrationsCard() {
  const { birthdays, anniversaries } = await getCelebrations();
  const month = formatManila(new Date(), "MMMM");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PartyPopper className="size-4" /> Celebrations in {month}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {birthdays.length === 0 && anniversaries.length === 0 ? (
          <EmptyState icon={CalendarHeart} title="No birthdays or work anniversaries this month" />
        ) : null}
        {birthdays.length ? (
          <ul className="space-y-1.5">
            {birthdays.map((b) => (
              <li key={b.id} className="flex items-center gap-2 text-sm">
                <Cake className="size-4 text-orange-600" />
                <span className="flex-1">{b.name}</span>
                <span className="text-xs text-muted-foreground">
                  {month.slice(0, 3)} {b.day}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {anniversaries.length ? (
          <ul className="space-y-1.5">
            {anniversaries.map((a) => (
              <li key={a.id} className="flex items-center gap-2 text-sm">
                <PartyPopper className="size-4 text-teal-600" />
                <span className="flex-1">
                  {a.name} · {a.years} {a.years === 1 ? "year" : "years"}
                </span>
                <span className="text-xs text-muted-foreground">
                  {month.slice(0, 3)} {a.day}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}
