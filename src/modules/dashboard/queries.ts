import "server-only";

import { db } from "@/lib/db";
import {
  addDays,
  cutoffFor,
  getCutoff,
  manilaEndOfDay,
  manilaStartOfDay,
  parseYmd,
  toManilaYmd,
  type Cutoff,
} from "@/lib/dates";
import {
  isImapConfigured,
  isMessengerConfigured,
  isViberConfigured,
  isWebsiteApiConfigured,
  isWebsiteWebhookConfigured,
  isWhatsAppConfigured,
} from "@/lib/env";

const ACTIVE_STATUSES = [
  "PROBATIONARY",
  "REGULAR",
  "CONTRACTUAL",
  "PROJECT_BASED",
  "ON_HOLD",
] as const;
export const activeEmployee = { deletedAt: null, status: { in: [...ACTIVE_STATUSES] } };

const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

// ── Shared widgets ────────────────────────────────────────────────────────────

export async function getLeaveBalances(
  employeeId: string | null,
  year = parseYmd(toManilaYmd()).year,
) {
  if (!employeeId) return [];
  const rows = await db.leaveBalance.findMany({
    where: { employeeId, year },
    include: { leaveType: { select: { code: true, name: true, sortOrder: true } } },
  });
  return rows
    .map((b) => {
      const available =
        Number(b.entitled) +
        Number(b.carriedOver) +
        Number(b.adjusted) -
        Number(b.used) -
        Number(b.pending) -
        Number(b.converted);
      return {
        code: b.leaveType.code,
        name: b.leaveType.name,
        entitled: Number(b.entitled) + Number(b.carriedOver) + Number(b.adjusted),
        used: Number(b.used),
        pending: Number(b.pending),
        available,
        sort: b.leaveType.sortOrder,
      };
    })
    .sort((a, b) => a.sort - b.sort);
}

export async function holidaySet(fromYmd: string, toYmd: string): Promise<Set<string>> {
  const rows = await db.holiday.findMany({
    where: {
      date: { gte: new Date(`${fromYmd}T00:00:00Z`), lte: new Date(`${toYmd}T00:00:00Z`) },
      type: { not: "SPECIAL_WORKING" },
    },
    select: { date: true },
  });
  return new Set(rows.map((r) => ymdOf(r.date)));
}

export interface PaydayInfo {
  cutoff: Cutoff;
  status: string;
  periodId: string | null;
}

/** The next pay date on or after today (from PayrollPeriod if created, else computed). */
export async function getNextPayday(): Promise<PaydayInfo> {
  const today = toManilaYmd();
  const holidays = await holidaySet(addDays(today, -20), addDays(today, 60));
  let c = getCutoff(today, { holidays });
  if (c.payDate < today) {
    const { year, month } = c;
    c =
      c.period === "A"
        ? cutoffFor(year, month, "B", { holidays })
        : getCutoff(addDays(c.end, 1), { holidays });
  }
  // A cut-off whose work period has ended but isn't paid yet is the "next payday".
  const current = getCutoff(today, { holidays });
  const prev =
    current.period === "A"
      ? getCutoff(addDays(current.start, -1), { holidays })
      : cutoffFor(current.year, current.month, "A", { holidays });
  if (prev.payDate >= today) c = prev;
  const period = await db.payrollPeriod.findUnique({
    where: { code: c.code },
    select: { id: true, status: true },
  });
  return { cutoff: c, status: period?.status ?? "OPEN", periodId: period?.id ?? null };
}

export async function getCelebrations(today = toManilaYmd()) {
  const { month, year } = parseYmd(today);
  const employees = await db.employee.findMany({
    where: activeEmployee,
    select: {
      id: true,
      firstName: true,
      lastName: true,
      nickname: true,
      birthDate: true,
      dateHired: true,
      department: { select: { name: true } },
    },
  });
  const birthdays = employees
    .filter((e) => e.birthDate && e.birthDate.getUTCMonth() + 1 === month)
    .map((e) => ({
      id: e.id,
      name: `${e.nickname ?? e.firstName} ${e.lastName}`,
      day: e.birthDate!.getUTCDate(),
      dept: e.department.name,
    }))
    .sort((a, b) => a.day - b.day);
  const anniversaries = employees
    .filter((e) => e.dateHired.getUTCMonth() + 1 === month && e.dateHired.getUTCFullYear() < year)
    .map((e) => ({
      id: e.id,
      name: `${e.nickname ?? e.firstName} ${e.lastName}`,
      day: e.dateHired.getUTCDate(),
      years: year - e.dateHired.getUTCFullYear(),
      dept: e.department.name,
    }))
    .sort((a, b) => a.day - b.day);
  return { birthdays, anniversaries };
}

// ── Admin ─────────────────────────────────────────────────────────────────────

export async function getAdminKpis() {
  const today = toManilaYmd();
  const in30 = addDays(today, 30);
  const todayDate = new Date(`${today}T00:00:00Z`);
  const [regular, probationary, pendingLeaves, probationDue, onLeave, presentRows, scheduledCount] =
    await Promise.all([
      db.employee.count({ where: { deletedAt: null, status: "REGULAR" } }),
      db.employee.count({ where: { deletedAt: null, status: "PROBATIONARY" } }),
      db.leaveRequest.count({ where: { status: { in: ["PENDING", "SUPERVISOR_APPROVED"] } } }),
      db.employee.count({
        where: {
          deletedAt: null,
          status: "PROBATIONARY",
          probationEndDate: { lte: new Date(`${in30}T00:00:00Z`) },
        },
      }),
      db.leaveRequest.count({
        where: { status: "APPROVED", startDate: { lte: todayDate }, endDate: { gte: todayDate } },
      }),
      db.attendanceLog.findMany({
        where: {
          type: "IN",
          timestamp: { gte: manilaStartOfDay(today), lte: manilaEndOfDay(today) },
        },
        distinct: ["employeeId"],
        select: { employeeId: true },
      }),
      db.employee.count({ where: activeEmployee }),
    ]);
  const late = await db.timesheet.count({ where: { date: todayDate, minutesLate: { gt: 0 } } });
  const present = presentRows.length;
  const absent = Math.max(0, scheduledCount - present - onLeave);
  const onHold = await db.employee.count({ where: { deletedAt: null, status: "ON_HOLD" } });
  return {
    regular,
    probationary,
    onHold,
    headcount: scheduledCount,
    pendingLeaves,
    probationDue,
    attendance: { present, late, absent, onLeave },
    payday: await getNextPayday(),
  };
}

export async function getPendingLeaves() {
  const rows = await db.leaveRequest.findMany({
    where: { status: { in: ["PENDING", "SUPERVISOR_APPROVED"] } },
    orderBy: { startDate: "asc" },
    take: 50,
    include: {
      leaveType: { select: { code: true, name: true, unlimited: true } },
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          employeeNo: true,
          departmentId: true,
          department: { select: { name: true } },
        },
      },
      attachment: { select: { id: true, originalName: true } },
    },
  });
  const balances = await db.leaveBalance.findMany({
    where: {
      OR: rows.map((r) => ({
        employeeId: r.employeeId,
        leaveTypeId: r.leaveTypeId,
        year: r.startDate.getUTCFullYear(),
      })),
    },
  });
  return rows.map((r) => {
    const b = balances.find(
      (x) =>
        x.employeeId === r.employeeId &&
        x.leaveTypeId === r.leaveTypeId &&
        x.year === r.startDate.getUTCFullYear(),
    );
    const available = b
      ? Number(b.entitled) +
        Number(b.carriedOver) +
        Number(b.adjusted) -
        Number(b.used) -
        Number(b.converted)
      : null;
    return {
      id: r.id,
      employeeId: r.employeeId,
      employeeName: `${r.employee.lastName}, ${r.employee.firstName}`,
      employeeNo: r.employee.employeeNo,
      department: r.employee.department.name,
      departmentId: r.employee.departmentId,
      type: r.leaveType.name,
      typeCode: r.leaveType.code,
      start: ymdOf(r.startDate),
      end: ymdOf(r.endDate),
      halfDay: r.halfDay,
      days: Number(r.days),
      reason: r.reason,
      attachment: r.attachment,
      balanceAfter: r.leaveType.unlimited || available === null ? null : available - Number(r.days),
      status: r.status,
    };
  });
}

export type PendingLeave = Awaited<ReturnType<typeof getPendingLeaves>>[number];

/** Side-sheet details: the employee's recent leaves and who else is off on those dates. */
export async function getLeaveContext(leaveId: string) {
  const leave = await db.leaveRequest.findUniqueOrThrow({
    where: { id: leaveId },
    include: { employee: true },
  });
  const [history, overlapping] = await Promise.all([
    db.leaveRequest.findMany({
      where: { employeeId: leave.employeeId, id: { not: leave.id } },
      orderBy: { startDate: "desc" },
      take: 8,
      include: { leaveType: { select: { name: true } } },
    }),
    db.leaveRequest.findMany({
      where: {
        id: { not: leave.id },
        status: { in: ["APPROVED", "PENDING", "SUPERVISOR_APPROVED"] },
        startDate: { lte: leave.endDate },
        endDate: { gte: leave.startDate },
      },
      include: {
        employee: {
          select: {
            firstName: true,
            lastName: true,
            departmentId: true,
            department: { select: { name: true } },
          },
        },
        leaveType: { select: { name: true } },
      },
    }),
  ]);
  return {
    history: history.map((h) => ({
      id: h.id,
      type: h.leaveType.name,
      start: ymdOf(h.startDate),
      end: ymdOf(h.endDate),
      days: Number(h.days),
      status: h.status,
    })),
    overlapping: overlapping.map((o) => ({
      id: o.id,
      name: `${o.employee.firstName} ${o.employee.lastName}`,
      department: o.employee.department.name,
      sameDepartment: o.employee.departmentId === leave.employee.departmentId,
      type: o.leaveType.name,
      start: ymdOf(o.startDate),
      end: ymdOf(o.endDate),
      status: o.status,
    })),
  };
}

export async function getHeadcountByDepartment() {
  const depts = await db.department.findMany({
    where: { isActive: true },
    select: { name: true, _count: { select: { employees: { where: activeEmployee } } } },
    orderBy: { sortOrder: "asc" },
  });
  return depts
    .map((d) => ({ department: d.name, headcount: d._count.employees }))
    .filter((d) => d.headcount > 0);
}

export async function getTurnoverThisYear() {
  const { year } = parseYmd(toManilaYmd());
  const start = new Date(`${year}-01-01T00:00:00Z`);
  const [separated, active] = await Promise.all([
    db.employee.count({ where: { separationDate: { gte: start } } }),
    db.employee.count({ where: activeEmployee }),
  ]);
  const avg = active + separated / 2;
  return { separated, ratePct: avg ? Math.round((separated / avg) * 1000) / 10 : 0 };
}

// ── Engineering ───────────────────────────────────────────────────────────────

export async function getEngineeringSummary(userId: string) {
  const today = toManilaYmd();
  const now = new Date();
  const weekEnd = manilaEndOfDay(addDays(today, 7));
  const [
    unassigned,
    mine,
    overdue,
    leadsToday,
    quotationsSent,
    inspections,
    jobs,
    lowStock,
    batchesToday,
  ] = await Promise.all([
    db.conversation.count({ where: { status: { in: ["OPEN", "PENDING"] }, assignedToId: null } }),
    db.conversation.count({ where: { status: { in: ["OPEN", "PENDING"] }, assignedToId: userId } }),
    db.conversation.count({
      where: { status: "OPEN", firstRespondedAt: null, firstResponseDueAt: { lt: now } },
    }),
    db.lead.count({ where: { source: "WEBSITE", createdAt: { gte: manilaStartOfDay(today) } } }),
    db.quotation.count({ where: { status: "SENT" } }),
    db.siteInspection.findMany({
      where: {
        scheduledAt: { gte: manilaStartOfDay(today), lte: weekEnd },
        status: { in: ["TENTATIVE", "SCHEDULED"] },
      },
      orderBy: { scheduledAt: "asc" },
      take: 6,
      include: { customer: { select: { name: true } } },
    }),
    db.jobOrder.findMany({
      where: { status: "ONGOING" },
      orderBy: { startDate: "asc" },
      take: 6,
      include: { customer: { select: { name: true } } },
    }),
    db.$queryRaw<
      Array<{ id: string; name: string; sku: string; qty: number; reorder: number; unit: string }>
    >`
      SELECT id, name, sku, "qtyOnHand"::float AS qty, "reorderPoint"::float AS reorder, unit
      FROM "StockItem" WHERE "isActive" AND "reorderPoint" > 0 AND "qtyOnHand" <= "reorderPoint"
      ORDER BY ("qtyOnHand" / NULLIF("reorderPoint", 0)) ASC LIMIT 6`,
    db.productionBatch.findMany({
      where: { plannedDate: new Date(`${today}T00:00:00Z`) },
      include: { product: { select: { name: true } } },
      take: 6,
    }),
  ]);
  return {
    inbox: { unassigned, mine, overdue },
    leadsToday,
    quotationsSent,
    inspections,
    jobs,
    lowStock,
    batchesToday,
  };
}

// ── IT ────────────────────────────────────────────────────────────────────────

export async function getItSummary() {
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const [
    activeUsers,
    locked,
    failed24h,
    outboxFailed,
    lastWebhook,
    cursors,
    lastBackup,
    recentAudit,
  ] = await Promise.all([
    db.user.count({ where: { isActive: true } }),
    db.user.count({ where: { lockedUntil: { gt: now } } }),
    db.auditLog.count({
      where: { action: { in: ["LOGIN_FAILED", "LOCKOUT"] }, at: { gte: dayAgo } },
    }),
    db.outbox.count({ where: { status: "FAILED" } }),
    db.webhookInbox.findFirst({
      where: { provider: "website" },
      orderBy: { receivedAt: "desc" },
      select: { receivedAt: true },
    }),
    db.syncCursor.findMany({ select: { name: true, lastSyncedAt: true, lastError: true } }),
    db.setting.findUnique({ where: { key: "ops.lastBackupAt" } }),
    db.auditLog.findMany({
      orderBy: { at: "desc" },
      take: 8,
      include: { actor: { select: { username: true } } },
    }),
  ]);
  const integrations = [
    {
      name: "Website webhooks",
      configured: isWebsiteWebhookConfigured(),
      last: lastWebhook?.receivedAt ?? null,
    },
    {
      name: "Website API",
      configured: isWebsiteApiConfigured(),
      last: cursors.find((c) => c.name.startsWith("website"))?.lastSyncedAt ?? null,
    },
    { name: "WhatsApp", configured: isWhatsAppConfigured(), last: null },
    { name: "Messenger", configured: isMessengerConfigured(), last: null },
    { name: "Viber", configured: isViberConfigured(), last: null },
    {
      name: "Email (IMAP)",
      configured: isImapConfigured(),
      last: cursors.find((c) => c.name.startsWith("imap"))?.lastSyncedAt ?? null,
    },
  ];
  return {
    activeUsers,
    locked,
    failed24h,
    outboxFailed,
    integrations,
    lastBackupAt: typeof lastBackup?.value === "string" ? lastBackup.value : null,
    recentAudit: recentAudit.map((a) => ({
      id: a.id,
      at: a.at,
      action: a.action,
      entity: a.entity,
      actor: a.actor?.username ?? "system",
    })),
  };
}

// ── Applicator ────────────────────────────────────────────────────────────────

export async function getMyDay(employeeId: string | null) {
  if (!employeeId) return null;
  const today = toManilaYmd();
  const todayDate = new Date(`${today}T00:00:00Z`);
  const [employee, punches, jobs, latestPayslip] = await Promise.all([
    db.employee.findUnique({ where: { id: employeeId }, include: { schedule: true } }),
    db.attendanceLog.findMany({
      where: {
        employeeId,
        timestamp: { gte: manilaStartOfDay(today), lte: manilaEndOfDay(today) },
      },
      orderBy: { timestamp: "asc" },
    }),
    db.jobAssignment.findMany({
      where: {
        employeeId,
        jobOrder: {
          status: { in: ["PLANNED", "ONGOING"] },
          OR: [{ startDate: null }, { startDate: { lte: todayDate } }],
        },
      },
      include: {
        jobOrder: {
          include: {
            customer: { select: { name: true } },
            crew: {
              include: { employee: { select: { firstName: true, lastName: true, mobile: true } } },
            },
          },
        },
      },
      take: 3,
    }),
    db.payslip.findFirst({
      // Only released payslips: the amount isn't shown before HR releases it
      where: { employeeId, releasedAt: { not: null }, run: { isCurrent: true } },
      orderBy: { run: { period: { payDate: "desc" } } },
      include: { run: { include: { period: true } } },
    }),
  ]);
  const last = punches.at(-1);
  return {
    schedule: employee?.schedule ?? null,
    punches: punches.map((p) => ({ id: p.id, type: p.type, at: p.timestamp, site: p.siteName })),
    clockedIn: last?.type === "IN" || last?.type === "BREAK_IN",
    jobs: jobs.map((j) => ({
      id: j.jobOrder.id,
      number: j.jobOrder.number,
      title: j.jobOrder.title,
      customer: j.jobOrder.customer.name,
      address: j.jobOrder.siteAddress,
      scope: j.jobOrder.scope,
      role: j.role,
      crew: j.jobOrder.crew.map((c) => ({
        name: `${c.employee.firstName} ${c.employee.lastName}`,
        role: c.role,
        mobile: c.employee.mobile,
      })),
    })),
    latestPayslip: latestPayslip
      ? {
          id: latestPayslip.id,
          code: latestPayslip.run.period.code,
          net: latestPayslip.netCentavos,
          payDate: ymdOf(latestPayslip.run.period.payDate),
        }
      : null,
  };
}
