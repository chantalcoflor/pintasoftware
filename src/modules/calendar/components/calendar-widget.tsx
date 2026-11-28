import { ArrowRight, CalendarDays } from "lucide-react";
import Link from "next/link";

import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SessionUser } from "@/lib/auth/session";
import {
  addDays,
  dayOfWeek,
  daysInMonth,
  eachDay,
  formatManila,
  manilaStartOfDay,
  parseYmd,
  toManilaYmd,
  ymd,
} from "@/lib/dates";
import { cn } from "@/lib/utils";

import { getEventsForUser } from "../queries";
import { toWall } from "../tz";
import type { CalendarItem } from "../types";

/** Manila dates an item covers (all-day end is exclusive). */
function daysOf(i: CalendarItem): string[] {
  const s = toManilaYmd(new Date(i.start));
  const e = toManilaYmd(new Date(Date.parse(i.end) - 1));
  return e < s ? [s] : eachDay(s, e);
}

function timeLabel(i: CalendarItem): string {
  if (i.allDay) return "All day";
  const s = new Date(`${toWall(i.start)}Z`);
  return s.toLocaleTimeString("en-PH", { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
}

/** Mini month + "Today and next 7 days" agenda for dashboards. */
export async function CalendarWidget({ user }: { user: SessionUser }) {
  const today = toManilaYmd();
  const { year, month } = parseYmd(today);
  const first = ymd(year, month, 1);
  const last = ymd(year, month, daysInMonth(year, month));
  const rangeEnd = addDays(today, 8) > addDays(last, 1) ? addDays(today, 8) : addDays(last, 1);
  const items = await getEventsForUser(user, {
    start: manilaStartOfDay(first),
    end: manilaStartOfDay(rangeEnd),
  });

  const marked = new Map<string, string[]>();
  for (const i of items)
    for (const d of daysOf(i)) marked.set(d, [...(marked.get(d) ?? []), i.color]);

  const agendaEnd = addDays(today, 7);
  const agenda = items
    .filter((i) => daysOf(i).some((d) => d >= today && d <= agendaEnd))
    .slice(0, 8);

  // Monday-first grid
  const lead = (dayOfWeek(first) + 6) % 7;
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...eachDay(first, last)];
  while (cells.length % 7) cells.push(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarDays className="size-4 text-muted-foreground" /> Company calendar
        </CardTitle>
        <CardAction>
          <Link
            href="/calendar"
            className="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
          >
            Open calendar <ArrowRight className="size-3.5" />
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-5 md:grid-cols-[minmax(0,15rem)_1fr]">
        <div>
          <p className="mb-2 text-sm font-medium">{formatManila(today, "MMMM yyyy")}</p>
          <div className="grid grid-cols-7 text-center text-[0.7rem] font-medium text-muted-foreground">
            {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
              <span key={i} className="py-1">
                {d}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 text-center text-xs">
            {cells.map((d, i) => {
              const colors = d ? (marked.get(d) ?? []) : [];
              return (
                <div key={i} className="flex h-8 flex-col items-center justify-center gap-0.5">
                  {d ? (
                    <>
                      <span
                        className={cn(
                          "grid size-6 place-items-center rounded-full tabular-nums",
                          d === today && "bg-primary font-semibold text-primary-foreground",
                        )}
                        aria-label={
                          colors.length
                            ? `${formatManila(d)}: ${colors.length} event${colors.length > 1 ? "s" : ""}`
                            : undefined
                        }
                      >
                        {parseYmd(d).day}
                      </span>
                      <span className="flex h-1 gap-0.5" aria-hidden>
                        {[...new Set(colors)].slice(0, 3).map((c) => (
                          <span key={c} className="size-1 rounded-full" style={{ background: c }} />
                        ))}
                      </span>
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Today and next 7 days</p>
          {agenda.length ? (
            <ul className="divide-y">
              {agenda.map((i) => {
                const firstDay = daysOf(i).find((d) => d >= today) ?? today;
                const content = (
                  <div className="flex items-start gap-3 py-2">
                    <span
                      aria-hidden
                      className="mt-1.5 size-2 shrink-0 rounded-full"
                      style={{ background: i.color }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{i.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {firstDay === today ? "Today" : formatManila(firstDay, "EEE, MMM d")} ·{" "}
                        {timeLabel(i)}
                        {i.location ? ` · ${i.location}` : ""}
                      </p>
                    </div>
                  </div>
                );
                return (
                  <li key={i.id}>
                    {i.sourceHref ? (
                      <Link
                        href={i.sourceHref}
                        className="-mx-2 block rounded-md px-2 hover:bg-muted"
                      >
                        {content}
                      </Link>
                    ) : (
                      content
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              Nothing scheduled this week. Holidays, paydays, approved leave and jobs will show up
              here.
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
