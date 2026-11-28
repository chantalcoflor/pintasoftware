import "server-only";

import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { notify } from "@/lib/notify";

import { expandOccurrences } from "./recurrence";

const WINDOW_MS = 15 * 60 * 1000;

/**
 * Sends reminders whose trigger time (start − reminder minutes) fell within the
 * last 15 minutes. Meant to be called every 15 minutes by a cron route (later
 * stage). Notifies the event's creator and attendees.
 */
export async function sendDueEventReminders(now = new Date()): Promise<number> {
  const maxLead = 1440 * 60 * 1000;
  const horizon = new Date(now.getTime() + maxLead);
  const events = await db.calendarEvent.findMany({
    where: {
      sourceType: null,
      NOT: { reminders: { isEmpty: true } },
      OR: [
        { start: { gt: new Date(now.getTime() - WINDOW_MS), lte: horizon } },
        { rrule: { not: null }, start: { lte: horizon } },
      ],
    },
  });
  let sent = 0;
  for (const e of events) {
    const duration = e.end.getTime() - e.start.getTime();
    const starts = e.rrule
      ? expandOccurrences(e.rrule, e.start, duration, now, horizon)
      : [e.start];
    for (const start of starts) {
      for (const minutes of e.reminders) {
        const trigger = start.getTime() - minutes * 60_000;
        if (trigger > now.getTime() - WINDOW_MS && trigger <= now.getTime()) {
          const recipients = [
            ...new Set([e.createdById, ...e.attendeeIds].filter((x): x is string => Boolean(x))),
          ];
          sent += await notify(recipients, {
            kind: "calendar.reminder",
            title: `${minutes >= 1440 ? "Tomorrow" : "In 1 hour"}: ${e.title}`,
            body: `${formatManila(start, e.allDay ? "EEE, MMM d" : "EEE, MMM d · h:mm a")}${e.location ? ` · ${e.location}` : ""}`,
            href: "/calendar",
          });
        }
      }
    }
  }
  return sent;
}
