"use server";

import { revalidatePath } from "next/cache";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { randomToken, sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

import { canCreateEvent, canEditEvent, hasAnyEditPermission } from "./permissions";
import { codesFor, departmentCodeMap, getEventsForUser } from "./queries";
import { recurrenceToRrule } from "./recurrence";
import { eventInputSchema, moveSchema, type EventInput } from "./schemas";
import type { CalendarItem } from "./types";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

function fail(e: unknown): { ok: false; error: string } {
  if (e instanceof AuthError) return { ok: false, error: e.message };
  console.error(e);
  return { ok: false, error: "Something went wrong. Please try again." };
}

/** Feed for the FullCalendar `events` callback. */
export async function fetchCalendarItems(
  startIso: string,
  endIso: string,
): Promise<CalendarItem[]> {
  const { user } = await requirePermission();
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return [];
  // Guard against huge ranges (list view can ask for long spans).
  const capped = new Date(Math.min(end.getTime(), start.getTime() + 400 * 86_400_000));
  return getEventsForUser(user, { start, end: capped });
}

function toData(input: ReturnType<typeof eventInputSchema.parse>) {
  const until = input.recurrenceUntil ? new Date(`${input.recurrenceUntil}T15:59:59Z`) : null; // end of that Manila day
  return {
    title: input.title,
    type: input.type,
    allDay: input.allDay,
    start: new Date(input.start),
    end: new Date(input.end),
    location: input.location || null,
    description: input.description || null,
    departmentIds: input.departmentIds,
    visibility: input.visibility,
    roleKeys: input.visibility === "ROLES" ? input.roleKeys : [],
    attendeeIds: input.attendeeIds,
    reminders: input.reminders,
    rrule: recurrenceToRrule(input.recurrence, until),
  };
}

export async function createCalendarEvent(raw: EventInput): Promise<ActionResult<{ id: string }>> {
  try {
    const { user } = await requirePermission();
    if (!hasAnyEditPermission(user))
      return { ok: false, error: "Your role can view the calendar but not add events." };
    const parsed = eventInputSchema.safeParse(raw);
    if (!parsed.success)
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
    const map = await departmentCodeMap();
    if (!canCreateEvent(user, codesFor(parsed.data.departmentIds, map))) {
      return {
        ok: false,
        error: parsed.data.departmentIds.length
          ? "You can only add events for your own departments."
          : "Only Admin can add company-wide events. Pick your department.",
      };
    }
    const created = await db.calendarEvent.create({
      data: { ...toData(parsed.data), createdById: user.id },
    });
    await audit({
      actorId: user.id,
      action: "CREATE",
      entity: "CalendarEvent",
      entityId: created.id,
      after: created,
    });
    revalidatePath("/calendar");
    return { ok: true, data: { id: created.id } };
  } catch (e) {
    return fail(e);
  }
}

async function loadEditable(id: string) {
  const { user } = await requirePermission();
  const event = await db.calendarEvent.findUnique({ where: { id } });
  if (!event || event.sourceType) throw new AuthError("That event can't be edited here.", 404);
  const map = await departmentCodeMap();
  if (
    !canEditEvent(user, {
      createdById: event.createdById,
      departmentCodes: codesFor(event.departmentIds, map),
    })
  ) {
    throw new AuthError("You can't edit this event.", 403);
  }
  return { user, event, map };
}

export async function updateCalendarEvent(id: string, raw: EventInput): Promise<ActionResult> {
  try {
    const { user, event, map } = await loadEditable(id);
    const parsed = eventInputSchema.safeParse(raw);
    if (!parsed.success)
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
    const isOwn = event.createdById === user.id;
    if (!isOwn && !canCreateEvent(user, codesFor(parsed.data.departmentIds, map))) {
      return { ok: false, error: "You can't move this event to those departments." };
    }
    if (
      isOwn &&
      !canCreateEvent(user, codesFor(parsed.data.departmentIds, map)) &&
      !user.permissions.has("calendar.editAll")
    ) {
      // Own event: may keep its existing departments, but not widen beyond the user's scope.
      const same =
        [...parsed.data.departmentIds].sort().join() === [...event.departmentIds].sort().join();
      if (!same) return { ok: false, error: "You can only use your own departments." };
    }
    const updated = await db.calendarEvent.update({ where: { id }, data: toData(parsed.data) });
    await audit({
      actorId: user.id,
      action: "UPDATE",
      entity: "CalendarEvent",
      entityId: id,
      before: event,
      after: updated,
    });
    revalidatePath("/calendar");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Drag-to-move / resize of a single (non-recurring) event. */
export async function moveCalendarEvent(raw: {
  id: string;
  start: string;
  end: string;
  allDay: boolean;
}): Promise<ActionResult> {
  try {
    const parsed = moveSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: "Invalid time." };
    const { user, event } = await loadEditable(parsed.data.id);
    if (event.rrule) return { ok: false, error: "Open a recurring event to change its time." };
    const start = new Date(parsed.data.start);
    const end = new Date(parsed.data.end);
    if (end <= start) return { ok: false, error: "End must be after start." };
    const updated = await db.calendarEvent.update({
      where: { id: event.id },
      data: { start, end, allDay: parsed.data.allDay },
    });
    await audit({
      actorId: user.id,
      action: "UPDATE",
      entity: "CalendarEvent",
      entityId: event.id,
      before: event,
      after: updated,
    });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCalendarEvent(id: string): Promise<ActionResult> {
  try {
    const { user, event } = await loadEditable(id);
    await db.calendarEvent.delete({ where: { id } });
    await audit({
      actorId: user.id,
      action: "DELETE",
      entity: "CalendarEvent",
      entityId: id,
      before: event,
    });
    revalidatePath("/calendar");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Creates (or replaces) the user's private iCal feed link. The URL is shown once. */
export async function generateCalendarFeedLink(): Promise<ActionResult<{ url: string }>> {
  try {
    const { user } = await requirePermission();
    const token = randomToken(24);
    await db.user.update({
      where: { id: user.id },
      data: { calendarFeedTokenHash: sha256(token) },
    });
    await audit({
      actorId: user.id,
      action: "UPDATE",
      entity: "User",
      entityId: user.id,
      after: { calendarFeed: "rotated" },
    });
    return { ok: true, data: { url: `${env().APP_URL}/api/calendar/feed/${token}` } };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeCalendarFeedLink(): Promise<ActionResult> {
  try {
    const { user } = await requirePermission();
    await db.user.update({ where: { id: user.id }, data: { calendarFeedTokenHash: null } });
    await audit({
      actorId: user.id,
      action: "UPDATE",
      entity: "User",
      entityId: user.id,
      after: { calendarFeed: "revoked" },
    });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
