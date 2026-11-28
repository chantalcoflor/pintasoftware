/**
 * Pinta seed. Idempotent (safe to re-run). Refuses to run in production unless
 * SEED_ALLOW_PROD=1. Prints the development logins once at the end.
 *
 *   npm run db:seed
 */
import { existsSync } from "node:fs";
import { join } from "node:path";

import { PrismaPg } from "@prisma/adapter-pg";
import argon2 from "argon2";
import { config } from "dotenv";

import { PERMISSIONS, ROLE_PERMISSIONS } from "../src/config/permissions";
import { ROLES } from "../src/config/roles";
import { PrismaClient } from "../src/generated/prisma/client";

import { CHART_OF_ACCOUNTS, DEPARTMENTS, HOLIDAYS, LEAVE_TYPES, POSITIONS } from "./seed/reference";
import { seedDemo } from "./seed/demo";
import {
  NIGHT_DIFF_BPS,
  PAGIBIG_2026,
  PHILHEALTH_2026,
  PREMIUMS,
  TAX_ANNUAL,
  TAX_MONTHLY,
  TAX_SEMI_MONTHLY,
  sss2025Brackets,
} from "./seed/rates";

config({ path: [".env.local", ".env"], quiet: true });

if (process.env.NODE_ENV === "production" && process.env.SEED_ALLOW_PROD !== "1") {
  console.error("Refusing to seed in production. Set SEED_ALLOW_PROD=1 if you really mean it.");
  process.exit(1);
}

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL!, max: 2 }),
});

const date = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const hash = (pw: string) =>
  argon2.hash(pw, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });

/** Development seed accounts (docs/pinta/PRODUCT.md). Change the domain before go-live. */
const SEED_USERS = [
  {
    roleKey: "ADMIN",
    email: "admin@pinta.cppmi.local",
    username: "admin",
    password: "Pinta-Admin-2026!",
    employee: {
      employeeNo: "201607",
      lastName: "Sample",
      firstName: "Admin",
      dept: "ADMIN",
      position: "Admin Head",
      basis: "MONTHLY" as const,
      monthly: 3_000_000,
    },
  },
  {
    roleKey: "ENGINEERING",
    email: "engineering@pinta.cppmi.local",
    username: "engineering",
    password: "Pinta-Eng-2026!",
    employee: {
      employeeNo: "201404",
      lastName: "Sample",
      firstName: "Engineer",
      dept: "OPERATIONS",
      position: "Tech'l Head",
      basis: "MONTHLY" as const,
      monthly: 2_180_000,
    },
  },
  {
    roleKey: "IT_ADMIN",
    email: "it@pinta.cppmi.local",
    username: "itadmin",
    password: "Pinta-IT-2026!",
    employee: {
      employeeNo: "202601",
      lastName: "Sample",
      firstName: "IT",
      dept: "IT",
      position: "IT Administrator",
      basis: "MONTHLY" as const,
      monthly: 2_500_000,
    },
  },
  {
    roleKey: "APPLICATOR",
    email: "applicator@pinta.cppmi.local",
    username: "202437",
    password: "Pinta-App-2026!",
    employee: {
      employeeNo: "202437",
      lastName: "Santos",
      firstName: "Mario",
      dept: "OPERATIONS",
      position: "Applicator",
      basis: "HOURLY" as const,
      hourly: 7_000,
      field: true,
    },
  },
] as const;

async function seedAuth() {
  for (const role of Object.values(ROLES)) {
    await db.role.upsert({
      where: { key: role.key },
      create: {
        key: role.key,
        label: role.label,
        description: role.description,
        homePath: role.home,
        isBuiltIn: true,
      },
      update: {
        label: role.label,
        description: role.description,
        homePath: role.home,
        isBuiltIn: true,
      },
    });
  }
  for (const [key, p] of Object.entries(PERMISSIONS)) {
    await db.permission.upsert({
      where: { key },
      create: { key, label: p.label, module: p.module },
      update: { label: p.label, module: p.module },
    });
  }
  for (const [roleKey, perms] of Object.entries(ROLE_PERMISSIONS)) {
    await db.rolePermission.deleteMany({ where: { roleKey, permissionKey: { notIn: perms } } });
    await db.rolePermission.createMany({
      data: perms.map((permissionKey) => ({ roleKey, permissionKey })),
      skipDuplicates: true,
    });
  }
}

async function seedOrg() {
  const depts = new Map<string, string>();
  for (const [i, [code, name]] of DEPARTMENTS.entries()) {
    const d = await db.department.upsert({
      where: { code },
      create: { code, name, sortOrder: i },
      update: { name, sortOrder: i },
    });
    depts.set(code, d.id);
  }
  const positions = new Map<string, string>();
  for (const [deptCode, title, isManagerial] of POSITIONS) {
    const departmentId = depts.get(deptCode)!;
    const p = await db.position.upsert({
      where: { departmentId_title: { departmentId, title } },
      create: { departmentId, title, isManagerial },
      update: { isManagerial },
    });
    positions.set(`${deptCode}:${title}`, p.id);
  }
  const schedule = await db.workSchedule.upsert({
    where: { name: "Regular Mon-Sat 7:00-16:00" },
    create: {
      name: "Regular Mon-Sat 7:00-16:00",
      days: [1, 2, 3, 4, 5, 6],
      startTime: "07:00",
      endTime: "16:00",
      breakMinutes: 60,
      restDays: [7],
      graceMinutes: 10,
      isDefault: true,
    },
    update: {},
  });
  for (const [ymd, name, type, proclamation] of HOLIDAYS) {
    await db.holiday.upsert({
      where: { date_name: { date: date(ymd), name } },
      create: { date: date(ymd), name, type, proclamation },
      update: { type, proclamation },
    });
  }
  return { depts, positions, scheduleId: schedule.id };
}

async function seedRates() {
  const from = date("2025-01-01");
  await db.contributionTable.upsert({
    where: { agency_effectiveFrom: { agency: "SSS", effectiveFrom: from } },
    create: {
      agency: "SSS",
      effectiveFrom: from,
      brackets: sss2025Brackets() as object[],
      source: "SSS 2025 contribution schedule (Circular 2024-006)",
    },
    update: { brackets: sss2025Brackets() as object[] },
  });
  const ph = date("2025-01-01");
  await db.contributionTable.upsert({
    where: { agency_effectiveFrom: { agency: "PHILHEALTH", effectiveFrom: ph } },
    create: {
      agency: "PHILHEALTH",
      effectiveFrom: ph,
      brackets: PHILHEALTH_2026,
      source: "PhilHealth 5% premium (2024 onward)",
    },
    update: { brackets: PHILHEALTH_2026 },
  });
  const hdmf = date("2024-02-01");
  await db.contributionTable.upsert({
    where: { agency_effectiveFrom: { agency: "PAGIBIG", effectiveFrom: hdmf } },
    create: {
      agency: "PAGIBIG",
      effectiveFrom: hdmf,
      brackets: PAGIBIG_2026,
      source: "HDMF Circular 460",
    },
    update: { brackets: PAGIBIG_2026 },
  });
  const tax = date("2023-01-01");
  for (const [frequency, brackets] of [
    ["SEMI_MONTHLY", TAX_SEMI_MONTHLY],
    ["MONTHLY", TAX_MONTHLY],
    ["ANNUAL", TAX_ANNUAL],
  ] as const) {
    await db.taxTable.upsert({
      where: { frequency_effectiveFrom: { frequency, effectiveFrom: tax } },
      create: {
        frequency,
        effectiveFrom: tax,
        brackets: brackets as unknown as object[],
        source: "TRAIN, RR 11-2018 Annex E",
      },
      update: { brackets: brackets as unknown as object[] },
    });
  }
  const prem = date("2018-01-01");
  for (const p of PREMIUMS) {
    for (const [workType, multiplierBps] of [
      ["REGULAR", p.regular],
      ["OVERTIME", p.overtime],
      ["UNWORKED", p.unworked],
      ["NIGHT_DIFF", NIGHT_DIFF_BPS],
    ] as const) {
      await db.premiumRule.upsert({
        where: {
          dayType_workType_effectiveFrom: { dayType: p.dayType, workType, effectiveFrom: prem },
        },
        create: {
          dayType: p.dayType,
          workType,
          multiplierBps,
          effectiveFrom: prem,
          source: "DOLE Labor Code rules",
        },
        update: { multiplierBps },
      });
    }
  }
  await db.minimumWage.upsert({
    where: {
      region_localityClass_effectiveFrom: {
        region: "IV-A",
        localityClass: "[CONFIRM] Naic class",
        effectiveFrom: date("2026-10-26"),
      },
    },
    create: {
      region: "IV-A",
      localityClass: "[CONFIRM] Naic class",
      dailyCentavos: 55_000,
      wageOrder: "IVA-23",
      effectiveFrom: date("2026-10-26"),
    },
    update: {},
  });
}

async function seedLeaveTypes() {
  for (const [i, t] of LEAVE_TYPES.entries()) {
    const data = {
      name: t.name,
      paid: t.paid,
      defaultDaysPerYear: t.days,
      requiresRegular: t.requiresRegular ?? false,
      minServiceMonths: t.minServiceMonths ?? 0,
      requiresAttachmentAfterDays: t.attachAfter ?? null,
      genderRestriction: t.gender ?? null,
      convertibleToCash: t.cash ?? false,
      countsCalendarDays: t.calendarDays ?? false,
      unlimited: t.unlimited ?? false,
      sortOrder: i,
      legalBasis: t.basis,
    };
    await db.leaveType.upsert({
      where: { code: t.code },
      create: { code: t.code, ...data },
      update: data,
    });
  }
}

async function seedAccounts() {
  for (const [code, name, type, systemKey, isCash] of CHART_OF_ACCOUNTS) {
    await db.ledgerAccount.upsert({
      where: { code },
      create: { code, name, type, systemKey: systemKey ?? null, isCash: isCash ?? false },
      update: { name, type, systemKey: systemKey ?? null, isCash: isCash ?? false },
    });
  }
}

async function seedUsers(org: Awaited<ReturnType<typeof seedOrg>>) {
  const privateFile = join(import.meta.dirname, "seed-data", "private", "cppmi-employees.json");
  if (existsSync(privateFile)) {
    console.info(
      "Found prisma/seed-data/private/cppmi-employees.json — real employees are loaded by the Stage 7B seed.",
    );
  }
  const year = 2026;
  const leaveTypes = await db.leaveType.findMany({ where: { code: { in: ["SIL", "BDAY"] } } });
  for (const u of SEED_USERS) {
    const e = u.employee;
    const departmentId = org.depts.get(e.dept)!;
    const positionId = org.positions.get(`${e.dept}:${e.position}`) ?? null;
    const employee = await db.employee.upsert({
      where: { employeeNo: e.employeeNo },
      create: {
        employeeNo: e.employeeNo,
        lastName: e.lastName,
        firstName: e.firstName,
        departmentId,
        positionId,
        scheduleId: org.scheduleId,
        status: "REGULAR",
        dateHired: date(`${e.employeeNo.slice(0, 4)}-01-15`),
        regularizationDate: date(`${e.employeeNo.slice(0, 4)}-07-14`),
        payBasis: e.basis,
        basicMonthlyCentavos: "monthly" in e ? e.monthly : null,
        hourlyRateCentavos: "hourly" in e ? e.hourly : null,
        isApplicatorField: "field" in e ? e.field : false,
      },
      update: {},
    });
    for (const lt of leaveTypes) {
      await db.leaveBalance.upsert({
        where: {
          employeeId_leaveTypeId_year: { employeeId: employee.id, leaveTypeId: lt.id, year },
        },
        create: {
          employeeId: employee.id,
          leaveTypeId: lt.id,
          year,
          entitled: lt.defaultDaysPerYear,
        },
        update: {},
      });
    }
    const existing = await db.user.findUnique({ where: { email: u.email } });
    if (!existing) {
      await db.user.create({
        data: {
          email: u.email,
          username: u.username,
          name: `${e.firstName} ${e.lastName}`,
          passwordHash: await hash(u.password),
          roleKey: u.roleKey,
          employeeId: employee.id,
          mustChangePassword: true,
        },
      });
    }
  }
}

async function seedSettings() {
  const defaults: Record<string, unknown> = {
    "security.require2faRoles": [],
    "company.itEmail": "coverall.incorporated@gmail.com",
    "payroll.cutoffs": { aStartDay: 26, aEndDay: 10, aPayDay: 15, bPayDay: 30 },
    "payroll.dailyRateDivisor": 261,
    "payroll.contributionSplit": "LEGACY_CPPMI",
    "payroll.withholdingMethod": "PER_CUTOFF",
    "payroll.engineMode": "COMPLIANT",
    "leave.supervisorApproval": false,
    "leave.conflictThreshold": 3,
    "timekeeping.plantGeofence": { lat: 14.3167, lng: 120.7667, radiusM: 300, confirm: true },
  };
  for (const [key, value] of Object.entries(defaults)) {
    await db.setting.upsert({
      where: { key },
      create: { key, value: value as object },
      update: {},
    });
  }
}

async function main() {
  console.info("Seeding Pinta…");
  await seedAuth();
  const org = await seedOrg();
  await seedRates();
  await seedLeaveTypes();
  await seedAccounts();
  await seedSettings();
  await seedUsers(org);
  if (process.env.SEED_DEMO !== "0" && process.env.NODE_ENV !== "production") {
    await seedDemo(db, org.scheduleId);
    console.info("Loaded demo data (fictional employees and leave). Set SEED_DEMO=0 to skip.");
  }
  console.info("\nDevelopment logins (each must set a new password at first sign-in):");
  console.table(
    SEED_USERS.map((u) => ({
      role: u.roleKey,
      login: `${u.email} / ${u.username}`,
      password: u.password,
      home: ROLES[u.roleKey].home,
    })),
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
