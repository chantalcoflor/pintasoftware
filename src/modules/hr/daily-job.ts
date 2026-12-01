import "server-only";

import { db } from "@/lib/db";
import { addDays, manilaStartOfDay, toManilaYmd } from "@/lib/dates";
import { notify } from "@/lib/notify";

import { isDeemedRegular, probationMilestones } from "./rules";
import { revokeAccessTraces } from "./separation";

const LOOKAHEAD_DAYS = 14;

/**
 * Daily HR job (cron 06:00 Manila):
 *  - DEADLINE calendar events + notifications for month-3/month-5 evaluations and probation ends
 *  - alerts when probation passed with no decision (regular by law)
 *  - deactivates logins of separated employees after their last working day
 * Idempotent: calendar events are keyed by (sourceType, sourceId).
 */
export async function runHrDailyJob(today = toManilaYmd()) {
  const run = await db.jobRun.create({ data: { name: "hr.daily" } });
  try {
    const hrUsers = (
      await db.user.findMany({
        where: { isActive: true, role: { permissions: { some: { permissionKey: "hr.manage" } } } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const adminDept = await db.department.findUnique({
      where: { code: "ADMIN" },
      select: { id: true },
    });

    const probationary = await db.employee.findMany({
      where: { deletedAt: null, status: "PROBATIONARY", probationEndDate: { not: null } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        dateHired: true,
        probationEndDate: true,
      },
    });
    let events = 0;
    let alerts = 0;
    for (const e of probationary) {
      const hired = e.dateHired.toISOString().slice(0, 10);
      const end = e.probationEndDate!.toISOString().slice(0, 10);
      const name = `${e.firstName} ${e.lastName}`;
      for (const m of probationMilestones(hired, end)) {
        const sourceId = `${e.id}:${m.key}`;
        const exists = await db.calendarEvent.findUnique({
          where: { sourceType_sourceId: { sourceType: "Probation", sourceId } },
        });
        if (!exists) {
          await db.calendarEvent.create({
            data: {
              title: `${m.label}: ${name}`,
              start: manilaStartOfDay(m.date),
              end: manilaStartOfDay(addDays(m.date, 1)),
              allDay: true,
              type: "DEADLINE",
              visibility: "ROLES",
              roleKeys: ["ADMIN"],
              departmentIds: adminDept ? [adminDept.id] : [],
              sourceType: "Probation",
              sourceId,
            },
          });
          events++;
        }
        const daysLeft = Math.round((Date.parse(m.date) - Date.parse(today)) / 86_400_000);
        if (daysLeft === LOOKAHEAD_DAYS || daysLeft === 3 || daysLeft === 0) {
          await notify(hrUsers, {
            kind: "hr.probation",
            title:
              daysLeft === 0
                ? `${m.label} today: ${name}`
                : `${m.label} in ${daysLeft} days: ${name}`,
            href: `/admin/hr/employees/${e.id}?tab=evaluations`,
            email: m.key === "end",
          });
          alerts++;
        }
      }
      if (isDeemedRegular("PROBATIONARY", end, today) && addDays(end, 1) === today) {
        await notify(hrUsers, {
          kind: "hr.probation",
          title: `Probation ended with no decision: ${name} is now regular by law`,
          body: "Record the regularization on the profile.",
          href: `/admin/hr/employees/${e.id}`,
          email: true,
        });
        alerts++;
      }
    }

    const separated = await db.user.findMany({
      where: {
        isActive: true,
        employee: { separationDate: { lt: new Date(`${today}T00:00:00Z`) } },
      },
      select: { id: true },
    });
    for (const u of separated) {
      await db.user.update({ where: { id: u.id }, data: { isActive: false } });
      await db.session.deleteMany({ where: { userId: u.id } });
      await revokeAccessTraces(u.id);
      await db.auditLog.create({
        data: {
          action: "UPDATE",
          entity: "User",
          entityId: u.id,
          after: { isActive: false, reason: "Separated: last working day passed" },
        },
      });
    }

    // Messages: channels follow HR, and old messages go when IT set a retention period
    const { purgeOldMessages, syncChannels } = await import("@/modules/chat/service");
    await syncChannels();
    const purged = await purgeOldMessages();
    const summary = `${events} deadline events, ${alerts} alerts, ${separated.length} logins deactivated, ${purged} old chat messages deleted`;
    await db.jobRun.update({
      where: { id: run.id },
      data: { finishedAt: new Date(), ok: true, summary },
    });
    return { events, alerts, deactivated: separated.length };
  } catch (err) {
    await db.jobRun.update({
      where: { id: run.id },
      data: { finishedAt: new Date(), ok: false, error: String(err).slice(0, 2000) },
    });
    throw err;
  }
}
