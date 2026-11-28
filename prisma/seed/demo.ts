/**
 * Development demo data (fictional people only — never real CPPMI data).
 * Loaded by `npm run db:seed` unless SEED_DEMO=0. Idempotent.
 */
import type { PrismaClient } from "../../src/generated/prisma/client";

const date = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

function manilaToday(): string {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
}
function shift(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const PEOPLE = [
  {
    no: "202650",
    last: "Dela Cruz",
    first: "Ana",
    dept: "ACCOUNTING",
    pos: "Bookkeeper",
    status: "PROBATIONARY",
    hired: -150,
    birthOffset: 3,
    field: false,
  },
  {
    no: "202651",
    last: "Reyes",
    first: "Jose",
    dept: "OPERATIONS",
    pos: "Applicator",
    status: "PROBATIONARY",
    hired: -60,
    birthOffset: 40,
    field: true,
  },
  {
    no: "202652",
    last: "Bautista",
    first: "Liza",
    dept: "PRODUCTION",
    pos: "Staff",
    status: "REGULAR",
    hired: -900,
    birthOffset: 12,
    field: false,
  },
  {
    no: "202653",
    last: "Garcia",
    first: "Paolo",
    dept: "OPERATIONS",
    pos: "Leadman",
    status: "REGULAR",
    hired: -1500,
    birthOffset: 90,
    field: true,
  },
  {
    no: "202654",
    last: "Mendoza",
    first: "Rhea",
    dept: "ENGINEERING",
    pos: "Estimator",
    status: "REGULAR",
    hired: -400,
    birthOffset: 200,
    field: false,
  },
  {
    no: "202655",
    last: "Villanueva",
    first: "Carlo",
    dept: "WAREHOUSE",
    pos: "Warehouse Staff",
    status: "REGULAR",
    hired: -2200,
    birthOffset: 5,
    field: false,
  },
  {
    no: "202656",
    last: "Ramos",
    first: "Nestor",
    dept: "FIELD",
    pos: "Applicator",
    status: "REGULAR",
    hired: -700,
    birthOffset: 150,
    field: true,
  },
  {
    no: "202657",
    last: "Torres",
    first: "Grace",
    dept: "ADMIN",
    pos: "HR and Payroll Officer",
    status: "PROBATIONARY",
    hired: -170,
    birthOffset: 260,
    field: false,
  },
] as const;

export async function seedDemo(db: PrismaClient, scheduleId: string) {
  const today = manilaToday();
  const year = Number(today.slice(0, 4));
  const [depts, positions, leaveTypes] = await Promise.all([
    db.department.findMany(),
    db.position.findMany({ include: { department: true } }),
    db.leaveType.findMany({ where: { code: { in: ["SIL", "BDAY", "SL"] } } }),
  ]);
  const sil = leaveTypes.find((t) => t.code === "SIL")!;
  const ids: Record<string, string> = {};
  for (const p of PEOPLE) {
    const departmentId = depts.find((d) => d.code === p.dept)!.id;
    const positionId =
      positions.find((x) => x.department.code === p.dept && x.title === p.pos)?.id ?? null;
    const hired = shift(today, p.hired);
    const probationEnd = p.status === "PROBATIONARY" ? shift(shift(hired, 182), -1) : null;
    const birth = `1990-${shift(today, p.birthOffset).slice(5)}`;
    const e = await db.employee.upsert({
      where: { employeeNo: p.no },
      create: {
        employeeNo: p.no,
        lastName: p.last,
        firstName: p.first,
        departmentId,
        positionId,
        scheduleId,
        status: p.status,
        dateHired: date(hired),
        probationEndDate: probationEnd ? date(probationEnd) : null,
        birthDate: date(birth),
        payBasis: p.field ? "HOURLY" : "MONTHLY",
        hourlyRateCentavos: p.field ? 7_000 : null,
        basicMonthlyCentavos: p.field ? null : 2_000_000,
        isApplicatorField: p.field,
        notes: "Demo employee (fictional)",
      },
      update: {},
    });
    ids[p.no] = e.id;
    await db.leaveBalance.upsert({
      where: { employeeId_leaveTypeId_year: { employeeId: e.id, leaveTypeId: sil.id, year } },
      create: { employeeId: e.id, leaveTypeId: sil.id, year, entitled: sil.defaultDaysPerYear },
      update: {},
    });
  }

  const pendingCount = await db.leaveRequest.count({
    where: { status: "PENDING", employee: { notes: "Demo employee (fictional)" } },
  });
  if (pendingCount === 0) {
    const reqs = [
      {
        no: "202652",
        start: shift(today, 3),
        end: shift(today, 4),
        days: 2,
        reason: "Family event in Batangas",
      },
      {
        no: "202656",
        start: shift(today, 7),
        end: shift(today, 7),
        days: 1,
        reason: "Child's school recognition day",
      },
      {
        no: "202655",
        start: shift(today, 3),
        end: shift(today, 3),
        days: 1,
        reason: "Medical check-up",
      },
    ];
    for (const r of reqs) {
      await db.leaveRequest.create({
        data: {
          employeeId: ids[r.no]!,
          leaveTypeId: sil.id,
          startDate: date(r.start),
          endDate: date(r.end),
          days: r.days,
          reason: r.reason,
          status: "PENDING",
        },
      });
      await db.leaveBalance.update({
        where: {
          employeeId_leaveTypeId_year: { employeeId: ids[r.no]!, leaveTypeId: sil.id, year },
        },
        data: { pending: { increment: r.days } },
      });
    }
  }
}
