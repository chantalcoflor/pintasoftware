/**
 * Pinta seed. Idempotent (safe to re-run). Refuses to run in production unless
 * SEED_ALLOW_PROD=1. Prints the development logins once at the end.
 *
 *   npm run db:seed
 */
import { PrismaPg } from "@prisma/adapter-pg";
import argon2 from "argon2";
import { config } from "dotenv";

import { PERMISSIONS, ROLE_PERMISSIONS } from "../src/config/permissions";
import { ROLES } from "../src/config/roles";
import { PrismaClient } from "../src/generated/prisma/client";

import { DEFAULT_RULES } from "../src/modules/automations/defaults";

import { readEmployeeFile, seedCppmiEmployees } from "./seed/cppmi";
import { DEMO_LOGIN_EMPLOYEE, seedDemoEmployees } from "./seed/demo";
import { CHART_OF_ACCOUNTS, DEPARTMENTS, HOLIDAYS, LEAVE_TYPES } from "./seed/reference";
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

/**
 * Development logins (docs/pinta/PRODUCT.md), linked to real CPPMI employees.
 * IT_ADMIN is a login with no 201 record (named Chantal Flor, per CPPMI).
 * Change the domain to CPPMI's real one before go-live.
 */
const SEED_USERS = [
  {
    roleKey: "ADMIN",
    email: "admin@pinta.cppmi.local",
    username: "admin",
    password: "Pinta-Admin-2026!",
    employeeNo: "201607",
  },
  {
    roleKey: "ENGINEERING",
    email: "engineering@pinta.cppmi.local",
    username: "engineering",
    password: "Pinta-Eng-2026!",
    employeeNo: "202232",
  },
  {
    roleKey: "IT_ADMIN",
    email: "it@pinta.cppmi.local",
    username: "itadmin",
    password: "Pinta-IT-2026!",
    employeeNo: null,
    name: "Chantal Flor",
  },
  {
    roleKey: "APPLICATOR",
    email: "applicator@pinta.cppmi.local",
    username: "202437",
    password: "Pinta-App-2026!",
    employeeNo: "202437",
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
  return { depts, scheduleId: schedule.id };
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

/** PINTA_DEMO=1: fictional people for training (scripts/seed-demo.ts), never CPPMI's real file. */
const DEMO = process.env.PINTA_DEMO === "1";

async function seedEmployeesAndUsers(scheduleId: string, depts: Map<string, string>) {
  if (DEMO) {
    const n = await seedDemoEmployees(db, scheduleId, depts, Number(new Date().toISOString().slice(0, 4)));
    console.info(`Demo: ${n} fictional employees.`);
  } else if ((await db.employee.count()) === 0) {
    const r = await seedCppmiEmployees(db, scheduleId);
    console.info(`Loaded ${r.total} CPPMI employees (${r.onHold} on hold for [CONFIRM]).`);
  } else {
    console.info("Employees already loaded; skipping (reset the database to reload).");
  }
  for (const u of SEED_USERS) {
    const employeeNo = u.employeeNo && DEMO ? (DEMO_LOGIN_EMPLOYEE[u.employeeNo] ?? null) : u.employeeNo;
    const employee = employeeNo
      ? await db.employee.findUnique({ where: { employeeNo } })
      : null;
    if (u.employeeNo && !employee)
      throw new Error(
        `Login ${u.username} should link to employee ${u.employeeNo}, which isn't in cppmi-employees.json.`,
      );
    const name = employee
      ? `${employee.firstName} ${employee.lastName}`
      : "name" in u
        ? u.name
        : u.username;
    const existing = await db.user.findUnique({ where: { email: u.email } });
    if (existing) {
      await db.user.update({
        where: { id: existing.id },
        data: { employeeId: employee?.id ?? null, name, roleKey: u.roleKey },
      });
    } else {
      await db.user.create({
        data: {
          email: u.email,
          username: u.username,
          name,
          passwordHash: await hash(u.password),
          roleKey: u.roleKey,
          employeeId: employee?.id ?? null,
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
    "crm.vatMode": "INCLUSIVE",
    "crm.vatRateBps": 1200,
    "crm.discountApprovalBps": 1000,
    "inventory.poApprovalCentavos": 5_000_000,
    "website.catalogWrite": false,
    "payroll.thirteenthWindow": "DEC_NOV",
    "payroll.requireSecondApprover": false,
    "payroll.legacyPhilhealthBps": 450,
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

/** CPPMI payslip lines in payslip order (docs: Stage 7B). Methods describe the engine step. */
const PAY_COMPONENTS = [
  { code: "BASIC", label: "Basic salary", kind: "EARNING", method: "HOURS_X_RATE", isBasic: true },
  { code: "ALLOWANCE", label: "Allowance", kind: "EARNING", method: "HOURS_X_AMOUNT" },
  { code: "OT", label: "Overtime", kind: "EARNING", method: "HOURS_X_RATE_X_MULTIPLIER" },
  { code: "SLVL", label: "SL/VL", kind: "EARNING", method: "HOURS_X_RATE", isBasic: true },
  { code: "LOAD", label: "Load allowance", kind: "EARNING", method: "FIXED" },
  { code: "REG_HOLIDAY", label: "Regular holiday", kind: "EARNING", method: "HOURS_X_RATE", isBasic: true },
  { code: "TRANSPO", label: "Transpo", kind: "EARNING", method: "FIXED" },
  { code: "ADJ", label: "Adjustment", kind: "EARNING", method: "FIXED" },
  { code: "PAGIBIG", label: "Pag-IBIG (HDMF)", kind: "DEDUCTION", method: "TABLE_LOOKUP", cutoff: "A" },
  { code: "WTAX", label: "Withholding tax", kind: "DEDUCTION", method: "TABLE_LOOKUP" },
  { code: "WATER", label: "Water", kind: "DEDUCTION", method: "FIXED", cutoff: "B" },
  { code: "SSS", label: "SSS", kind: "DEDUCTION", method: "TABLE_LOOKUP", cutoff: "B" },
  { code: "PHILHEALTH", label: "PhilHealth", kind: "DEDUCTION", method: "PERCENT_OF_BASE", cutoff: "B" },
  { code: "CASH_ADVANCE", label: "Cash advance", kind: "DEDUCTION", method: "LEDGER" },
  { code: "SSS_LOAN", label: "SSS loan", kind: "DEDUCTION", method: "LEDGER" },
  { code: "PAGIBIG_LOAN", label: "Pag-IBIG loan", kind: "DEDUCTION", method: "LEDGER", cutoff: "B" },
  { code: "CARRY_IN", label: "Balance from last cut-off", kind: "DEDUCTION", method: "FIXED" },
  { code: "SSS_ER", label: "SSS (employer)", kind: "EMPLOYER", method: "TABLE_LOOKUP", cutoff: "B", showOnPayslip: false },
  { code: "PHILHEALTH_ER", label: "PhilHealth (employer)", kind: "EMPLOYER", method: "PERCENT_OF_BASE", cutoff: "B", showOnPayslip: false },
  { code: "PAGIBIG_ER", label: "Pag-IBIG (employer)", kind: "EMPLOYER", method: "TABLE_LOOKUP", cutoff: "A", showOnPayslip: false },
] as const;

async function seedPayComponents() {
  let order = 10;
  for (const c of PAY_COMPONENTS) {
    const data = {
      label: c.label,
      kind: c.kind,
      method: c.method,
      cutoff: ("cutoff" in c ? c.cutoff : "BOTH") as "A" | "B" | "BOTH",
      payslipOrder: order,
      showOnPayslip: "showOnPayslip" in c ? c.showOnPayslip : true,
      isBasic: "isBasic" in c ? c.isBasic : false,
    };
    await db.payComponent.upsert({ where: { code: c.code }, create: { code: c.code, ...data }, update: data });
    order += 10;
  }
}

async function main() {
  // Refuse to run without CPPMI's real employee file (demo mode uses fictional people instead).
  if (DEMO) {
    if (!/demo/i.test(new URL(process.env.DATABASE_URL!).pathname)) throw new Error("Demo data goes only into a database whose name contains 'demo'.");
  } else readEmployeeFile();
  console.info("Seeding Pinta…");
  await seedAuth();
  const org = await seedOrg();
  await seedRates();
  await seedPayComponents();
  for (const w of [
    { code: "PLANT", name: "Plant warehouse", kind: "WAREHOUSE" },
    { code: "PROD", name: "Production", kind: "PRODUCTION" },
    { code: "TRUCK", name: "Truck / site", kind: "SITE" },
  ])
    await db.warehouse.upsert({ where: { code: w.code }, create: w, update: {} });
  await seedLeaveTypes();
  await seedAccounts();
  await seedSettings();
  await seedEmployeesAndUsers(org.scheduleId, org.depts);
  // Stage 13 default automations (created once; edits in Pinta are kept)
  for (const r of DEFAULT_RULES) {
    await db.automationRule.upsert({ where: { key: r.key }, create: { key: r.key, name: r.name, event: r.event, delayMinutes: r.delayMinutes, conditions: r.conditions as never, actions: r.actions as never }, update: {} });
  }
  console.info("\nDevelopment logins (each must set a new password at first sign-in):");
  console.table(
    SEED_USERS.map((u) => ({
      role: u.roleKey,
      login: `${u.email} / ${u.username}`,
      password: u.password,
      employee: u.employeeNo ?? "(no 201 record)",
      home: ROLES[u.roleKey].home,
    })),
  );
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
