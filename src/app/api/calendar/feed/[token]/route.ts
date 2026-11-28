import { getEventsForUser } from "@/modules/calendar/queries";
import { serializeCalendar, type IcalEvent } from "@/modules/calendar/ical";
import type { SessionUser } from "@/lib/auth/session";
import { sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";

/** Private iCal feed: /api/calendar/feed/<token>. The token is stored only as SHA-256. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const clean = token.replace(/\.ics$/, "");
  if (!/^[A-Za-z0-9_-]{20,}$/.test(clean)) return new Response("Not found", { status: 404 });
  if (!(await rateLimit(`ical:${sha256(clean).slice(0, 16)}`, 60, 60 * 60 * 1000))) {
    return new Response("Too many requests", { status: 429 });
  }
  const u = await db.user.findUnique({
    where: { calendarFeedTokenHash: sha256(clean) },
    include: {
      role: { include: { permissions: { select: { permissionKey: true } } } },
      employee: { select: { employeeNo: true, departmentId: true } },
    },
  });
  if (!u || !u.isActive) return new Response("Not found", { status: 404 });
  const user: SessionUser = {
    id: u.id,
    name: u.name,
    email: u.email,
    username: u.username,
    roleKey: u.roleKey,
    roleLabel: u.role.label,
    homePath: u.role.homePath,
    employeeId: u.employeeId,
    employeeNo: u.employee?.employeeNo ?? null,
    departmentId: u.employee?.departmentId ?? null,
    mustChangePassword: u.mustChangePassword,
    twoFactorEnabled: u.twoFactorEnabled,
    permissions: new Set(u.role.permissions.map((p) => p.permissionKey)),
  };
  const now = Date.now();
  const items = await getEventsForUser(user, {
    start: new Date(now - 30 * 86_400_000),
    end: new Date(now + 365 * 86_400_000),
  });
  const app = env().APP_URL;
  // Recurring manual events are sent once with their RRULE instead of every occurrence.
  const seenSeries = new Set<string>();
  const master = new Map<string, { start: Date; end: Date }>();
  if (items.some((i) => i.isOccurrence)) {
    const ids = [...new Set(items.filter((i) => i.isOccurrence).map((i) => i.eventId!))];
    for (const e of await db.calendarEvent.findMany({
      where: { id: { in: ids } },
      select: { id: true, start: true, end: true },
    })) {
      master.set(e.id, { start: e.start, end: e.end });
    }
  }
  const events = items.flatMap((i): IcalEvent[] => {
    if (i.isOccurrence && i.eventId) {
      if (seenSeries.has(i.eventId)) return [];
      seenSeries.add(i.eventId);
      const m = master.get(i.eventId);
      if (!m) return [];
      return [
        {
          uid: `${i.eventId}@pinta`,
          title: i.title,
          start: m.start,
          end: m.end,
          allDay: i.allDay,
          location: i.location,
          description: i.description,
          rrule: i.rrule,
          categories: [i.type],
        },
      ];
    }
    return [
      {
        uid: `${i.id.replace(/[^A-Za-z0-9:_-]/g, "")}@pinta`,
        title: i.title,
        start: new Date(i.start),
        end: new Date(i.end),
        allDay: i.allDay,
        location: i.location,
        description: i.description,
        url: i.sourceHref ? `${app}${i.sourceHref}` : null,
        categories: [i.type],
      },
    ];
  });
  return new Response(serializeCalendar(events, "Pinta · CPPMI"), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="pinta.ics"',
      "Cache-Control": "private, max-age=300",
    },
  });
}
