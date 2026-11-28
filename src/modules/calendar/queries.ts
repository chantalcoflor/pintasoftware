import "server-only";

import type { CalendarEvent } from "@/generated/prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

import { autoLayers } from "./layers";
import { canEditEvent, canSeeEvent } from "./permissions";
import { expandOccurrences } from "./recurrence";
import { EVENT_TYPE_META, type CalendarItem, type EventType } from "./types";

export type { CalendarItem } from "./types";

/** Department id → code map (small table; cached per call site). */
export async function departmentCodeMap(): Promise<Map<string, string>> {
  const rows = await db.department.findMany({ select: { id: true, code: true } });
  return new Map(rows.map((r) => [r.id, r.code]));
}

export function codesFor(ids: readonly string[], map: Map<string, string>): string[] {
  return ids.map((id) => map.get(id) ?? `UNKNOWN:${id}`);
}

function toItem(
  e: CalendarEvent,
  user: SessionUser,
  deptCodes: Map<string, string>,
  start: Date,
  isOccurrence: boolean,
): CalendarItem {
  const duration = e.end.getTime() - e.start.getTime();
  const type = e.type as EventType;
  const editable = canEditEvent(user, {
    createdById: e.createdById,
    departmentCodes: codesFor(e.departmentIds, deptCodes),
  });
  return {
    id: isOccurrence ? `${e.id}::${start.toISOString()}` : e.id,
    eventId: e.id,
    title: e.title,
    start: start.toISOString(),
    end: new Date(start.getTime() + duration).toISOString(),
    allDay: e.allDay,
    type,
    color: e.color ?? EVENT_TYPE_META[type].color,
    readOnly: !editable,
    sourceHref: null,
    location: e.location,
    description: e.description,
    departmentIds: e.departmentIds,
    visibility: e.visibility,
    roleKeys: e.roleKeys,
    attendeeIds: e.attendeeIds,
    rrule: e.rrule,
    reminders: e.reminders,
    createdById: e.createdById,
    isOccurrence,
  };
}

/** Manual events visible to the user in the range, recurring series expanded. */
export async function manualEventsForUser(
  user: SessionUser,
  range: { start: Date; end: Date },
): Promise<CalendarItem[]> {
  const rows = await db.calendarEvent.findMany({
    where: {
      sourceType: null,
      OR: [
        { start: { lt: range.end }, end: { gt: range.start } },
        { rrule: { not: null }, start: { lt: range.end } },
      ],
    },
    orderBy: { start: "asc" },
  });
  const deptCodes = await departmentCodeMap();
  const out: CalendarItem[] = [];
  for (const e of rows) {
    if (!canSeeEvent(user, e)) continue;
    if (e.rrule) {
      const duration = e.end.getTime() - e.start.getTime();
      for (const occ of expandOccurrences(e.rrule, e.start, duration, range.start, range.end)) {
        out.push(toItem(e, user, deptCodes, occ, true));
      }
    } else {
      out.push(toItem(e, user, deptCodes, e.start, false));
    }
  }
  return out;
}

/** Everything the user can see in the range: manual events plus auto layers. */
export async function getEventsForUser(
  user: SessionUser,
  range: { start: Date; end: Date },
): Promise<CalendarItem[]> {
  const [manual, auto] = await Promise.all([
    manualEventsForUser(user, range),
    autoLayers(user, range),
  ]);
  return [...auto, ...manual].sort(
    (a, b) => a.start.localeCompare(b.start) || Number(b.allDay) - Number(a.allDay),
  );
}

export async function calendarFilters() {
  const departments = await db.department.findMany({
    where: { isActive: true },
    select: { id: true, code: true, name: true },
    orderBy: { sortOrder: "asc" },
  });
  return { departments };
}

export async function calendarPeople() {
  return db.user.findMany({
    where: { isActive: true },
    select: { id: true, name: true, username: true },
    orderBy: { name: "asc" },
  });
}
