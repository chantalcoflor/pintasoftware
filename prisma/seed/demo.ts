/**
 * Demo people for training sessions (Stage 14): 60 FICTIONAL employees with pay profiles and
 * leave balances. Names are generated from common Filipino given and family names, numbers are
 * DEMO-0001…, and nothing comes from CPPMI's real employee file. Deterministic (same every run).
 */
import type { PrismaClient } from "../../src/generated/prisma/client";

const FIRST = ["Juan", "Maria", "Jose", "Ana", "Mark", "Grace", "Paolo", "Liza", "Ramon", "Joy", "Carlo", "Rica", "Noel", "Mae", "Arnel", "Kristine", "Dennis", "Lovely", "Jayson", "Cherry"];
const LAST = ["Dela Cruz", "Santos", "Reyes", "Garcia", "Mendoza", "Torres", "Ramos", "Aquino", "Bautista", "Villanueva", "Flores", "Gonzales", "Castillo", "Navarro", "Fernandez", "Domingo"];
const PLAN: Array<[dept: string, title: string, count: number, field: boolean, hourlyPeso: [number, number]]> = [
  ["ADMIN", "Admin staff", 6, false, [80, 95]],
  ["OFFICERS", "Department head", 3, false, [150, 190]],
  ["OPERATIONS", "Applicator", 24, true, [75, 90]],
  ["OPERATIONS", "Leadman", 5, true, [90, 110]],
  ["PRODUCTION", "Production operator", 10, false, [75, 88]],
  ["RND", "Chemist", 2, false, [120, 140]],
  ["MAINTENANCE", "Maintenance technician", 3, false, [80, 95]],
  ["LOGISTICS", "Driver", 4, false, [78, 90]],
  ["SECURITY", "Security guard", 3, false, [75, 80]],
];

/** Small deterministic PRNG so the demo is the same every time. */
export function rng(seed = 20261201) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export async function seedDemoEmployees(db: PrismaClient, scheduleId: string, depts: Map<string, string>, year: number) {
  const rand = rng();
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)]!;
  const leaveTypes = await db.leaveType.findMany();
  let n = 0;
  for (const [dept, title, count, field, [lo, hi]] of PLAN) {
    const departmentId = depts.get(dept);
    if (!departmentId) throw new Error(`Department ${dept} missing`);
    const position = await db.position.upsert({ where: { departmentId_title: { departmentId, title } }, create: { departmentId, title, isManagerial: /head/i.test(title) }, update: {} });
    for (let i = 0; i < count; i++) {
      n++;
      const employeeNo = `DEMO-${String(n).padStart(4, "0")}`;
      if (await db.employee.findUnique({ where: { employeeNo } })) continue;
      const hired = new Date(Date.UTC(year - 1 - Math.floor(rand() * 8), Math.floor(rand() * 12), 1 + Math.floor(rand() * 27)));
      const probationary = n % 11 === 0;
      const hourly = Math.round((lo + rand() * (hi - lo)) * 100);
      const emp = await db.employee.create({
        data: {
          employeeNo,
          firstName: pick(FIRST),
          lastName: pick(LAST),
          departmentId,
          positionId: position.id,
          scheduleId,
          status: probationary ? "PROBATIONARY" : "REGULAR",
          dateHired: probationary ? new Date(Date.UTC(year, 7, 1)) : hired,
          regularizationDate: probationary ? null : hired,
          payBasis: "HOURLY",
          hourlyRateCentavos: hourly,
          isApplicatorField: field,
          mobile: `0917${String(1000000 + n * 7919).slice(-7)}`,
          payProfile: { create: { payBasis: "HOURLY", hourlyRateCentavos: hourly, hourlyRateExact: (hourly / 100).toFixed(4), payMethod: n % 3 === 0 ? "BANK" : "CASH" } },
        },
      });
      for (const lt of leaveTypes) {
        const days = Number(lt.defaultDaysPerYear);
        if (days > 0) await db.leaveBalance.create({ data: { employeeId: emp.id, leaveTypeId: lt.id, year, entitled: days } });
      }
    }
  }
  return n;
}

/** Dev logins link to demo people instead of real ones. */
export const DEMO_LOGIN_EMPLOYEE: Record<string, string> = { "201607": "DEMO-0001", "202232": "DEMO-0034", "202437": "DEMO-0010" };
