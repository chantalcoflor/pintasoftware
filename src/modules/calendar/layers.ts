import "server-only";

/**
 * Auto layers, computed at query time from their source tables. They are
 * read-only in the calendar and link back to the page that owns them.
 */
import type { SessionUser } from "@/lib/auth/session";
import { addDays, cutoffFor, manilaStartOfDay, parseYmd, toManilaYmd, type Ymd } from "@/lib/dates";
import { db } from "@/lib/db";

import { EVENT_TYPE_META, type CalendarItem, type EventType } from "./types";

/** Date-only columns come back as UTC midnight of that calendar date. */
const dateCol = (d: Date): Ymd => d.toISOString().slice(0, 10);

function allDayItem(
  id: string,
  type: EventType,
  title: string,
  startYmd: Ymd,
  endYmdInclusive: Ymd,
  extra: Partial<CalendarItem> = {},
): CalendarItem {
  return {
    id,
    eventId: null,
    title,
    start: manilaStartOfDay(startYmd).toISOString(),
    end: manilaStartOfDay(addDays(endYmdInclusive, 1)).toISOString(),
    allDay: true,
    type,
    color: EVENT_TYPE_META[type].color,
    readOnly: true,
    sourceHref: null,
    location: null,
    description: null,
    departmentIds: [],
    visibility: "ALL",
    roleKeys: [],
    attendeeIds: [],
    rrule: null,
    reminders: [],
    createdById: null,
    isOccurrence: false,
    ...extra,
  };
}

export async function holidayLayer(range: { start: Date; end: Date }): Promise<CalendarItem[]> {
  const from = new Date(`${toManilaYmd(range.start)}T00:00:00Z`);
  const to = new Date(`${toManilaYmd(range.end)}T00:00:00Z`);
  const rows = await db.holiday.findMany({
    where: { date: { gte: from, lte: to } },
    orderBy: { date: "asc" },
  });
  return rows.map((h) => {
    const d = dateCol(h.date);
    const kind =
      h.type === "REGULAR"
        ? "Regular holiday"
        : h.type === "SPECIAL_WORKING"
          ? "Special working day"
          : "Special non-working day";
    return allDayItem(`holiday:${h.id}`, "HOLIDAY", h.name, d, d, {
      description: `${kind}${h.proclamation ? ` · ${h.proclamation}` : ""}`,
    });
  });
}

/** Paydays from PayrollPeriod; months without stored periods are derived from cutoffFor(). */
export async function paydayLayer(
  user: SessionUser,
  range: { start: Date; end: Date },
): Promise<CalendarItem[]> {
  const startYmd = toManilaYmd(range.start);
  const endYmd = toManilaYmd(range.end);
  const from = new Date(`${startYmd}T00:00:00Z`);
  const to = new Date(`${endYmd}T00:00:00Z`);
  const [periods, holidays] = await Promise.all([
    db.payrollPeriod.findMany({ where: { payDate: { gte: from, lte: to } } }),
    db.holiday.findMany({
      where: {
        date: { gte: new Date(from.getTime() - 40 * 86_400_000), lte: to },
        type: "REGULAR",
      },
      select: { date: true },
    }),
  ]);
  const href = user.permissions.has("payroll.view") ? "/admin/payroll" : "/me/payslips";
  const seen = new Set(periods.map((p) => p.code));
  const items = periods.map((p) => {
    const d = dateCol(p.payDate);
    return allDayItem(
      `payday:${p.code}`,
      "PAYDAY",
      `Payday · ${p.half === "A" ? "1st" : "2nd"} cut-off`,
      d,
      d,
      {
        sourceHref: href,
        description: `Pay period ${p.code}`,
      },
    );
  });
  const holidaySet = new Set(holidays.map((h) => dateCol(h.date)));
  let { year, month } = parseYmd(startYmd);
  const last = parseYmd(endYmd);
  while (year < last.year || (year === last.year && month <= last.month)) {
    for (const half of ["A", "B"] as const) {
      const c = cutoffFor(year, month, half, { holidays: holidaySet });
      if (seen.has(c.code) || c.payDate < startYmd || c.payDate > endYmd) continue;
      items.push(
        allDayItem(
          `payday:${c.code}`,
          "PAYDAY",
          `Payday · ${half === "A" ? "1st" : "2nd"} cut-off`,
          c.payDate,
          c.payDate,
          {
            sourceHref: href,
            description: `Pay period ${c.code} (${c.start} to ${c.end})`,
          },
        ),
      );
    }
    month++;
    if (month > 12) {
      month = 1;
      year++;
    }
  }
  return items;
}

/** Approved leave: name and leave type only, never the reason. */
export async function leaveLayer(
  user: SessionUser,
  range: { start: Date; end: Date },
): Promise<CalendarItem[]> {
  const from = new Date(`${toManilaYmd(range.start)}T00:00:00Z`);
  const to = new Date(`${toManilaYmd(range.end)}T00:00:00Z`);
  const rows = await db.leaveRequest.findMany({
    where: { status: "APPROVED", startDate: { lte: to }, endDate: { gte: from } },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      halfDay: true,
      employee: { select: { firstName: true, lastName: true, nickname: true, departmentId: true } },
      leaveType: { select: { name: true } },
    },
  });
  const href = user.permissions.has("leave.approve") ? "/admin/leave" : null;
  return rows.map((l) => {
    const name = `${l.employee.nickname ?? l.employee.firstName} ${l.employee.lastName}`;
    return allDayItem(
      `leave:${l.id}`,
      "LEAVE",
      `${name} · ${l.leaveType.name}${l.halfDay ? ` (${l.halfDay})` : ""}`,
      dateCol(l.startDate),
      dateCol(l.endDate),
      {
        sourceHref: href,
        departmentIds: [l.employee.departmentId],
      },
    );
  });
}

export async function jobLayer(
  user: SessionUser,
  range: { start: Date; end: Date },
): Promise<CalendarItem[]> {
  const from = new Date(`${toManilaYmd(range.start)}T00:00:00Z`);
  const to = new Date(`${toManilaYmd(range.end)}T00:00:00Z`);
  const canOps = user.permissions.has("ops.view");
  const rows = await db.jobOrder.findMany({
    where: {
      startDate: { not: null, lte: to },
      OR: [{ endDate: { gte: from } }, { endDate: null, startDate: { gte: from } }],
      status: { not: "CANCELLED" },
      ...(canOps ? {} : { crew: { some: { employeeId: user.employeeId ?? "__none__" } } }),
    },
    select: {
      id: true,
      number: true,
      title: true,
      siteAddress: true,
      startDate: true,
      endDate: true,
      customer: { select: { name: true } },
    },
  });
  return rows.map((j) => {
    const s = dateCol(j.startDate!);
    return allDayItem(
      `job:${j.id}`,
      "JOB",
      `${j.number} · ${j.customer.name}`,
      s,
      j.endDate ? dateCol(j.endDate) : s,
      {
        sourceHref: canOps ? `/engineering/jobs/${j.id}` : "/me/jobs",
        location: j.siteAddress,
        description: j.title,
      },
    );
  });
}

export async function inspectionLayer(
  user: SessionUser,
  range: { start: Date; end: Date },
): Promise<CalendarItem[]> {
  const rows = await db.siteInspection.findMany({
    where: { scheduledAt: { gte: range.start, lt: range.end }, status: { not: "CANCELLED" } },
    select: {
      id: true,
      number: true,
      address: true,
      scheduledAt: true,
      status: true,
      customer: { select: { name: true } },
    },
  });
  return rows.map((i) => {
    const start = i.scheduledAt!;
    return {
      ...allDayItem(
        `inspection:${i.id}`,
        "INSPECTION",
        `Inspection · ${i.customer.name}${i.status === "TENTATIVE" ? " (tentative)" : ""}`,
        toManilaYmd(start),
        toManilaYmd(start),
        {
          sourceHref: user.permissions.has("ops.view") ? `/engineering/inspections/${i.id}` : null,
          location: i.address,
          description: i.number,
        },
      ),
      allDay: false,
      start: start.toISOString(),
      end: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
    };
  });
}

export async function productionLayer(
  user: SessionUser,
  range: { start: Date; end: Date },
): Promise<CalendarItem[]> {
  const from = new Date(`${toManilaYmd(range.start)}T00:00:00Z`);
  const to = new Date(`${toManilaYmd(range.end)}T00:00:00Z`);
  const rows = await db.productionBatch.findMany({
    where: { plannedDate: { gte: from, lte: to }, status: { not: "CANCELLED" } },
    select: {
      id: true,
      batchNo: true,
      colorName: true,
      plannedDate: true,
      product: { select: { name: true } },
    },
  });
  return rows.map((b) => {
    const d = dateCol(b.plannedDate);
    return allDayItem(
      `batch:${b.id}`,
      "PRODUCTION",
      `${b.batchNo} · ${b.product.name}${b.colorName ? ` ${b.colorName}` : ""}`,
      d,
      d,
      {
        sourceHref: user.permissions.has("production.view")
          ? `/engineering/production/${b.id}`
          : null,
      },
    );
  });
}

export async function autoLayers(
  user: SessionUser,
  range: { start: Date; end: Date },
): Promise<CalendarItem[]> {
  const parts = await Promise.all([
    holidayLayer(range),
    paydayLayer(user, range),
    leaveLayer(user, range),
    jobLayer(user, range),
    inspectionLayer(user, range),
    productionLayer(user, range),
  ]);
  return parts.flat();
}
