/**
 * Run by tests/e2e/global-setup.ts via tsx: puts the four development accounts back into a known
 * state (seed password, no forced change, unlocked, signed out). Local DB only.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import argon2 from "argon2";
import { config } from "dotenv";

import { PrismaClient } from "../../src/generated/prisma/client";

import { E2E_ACCOUNTS, E2E_LEAVE_REASON, LOCKOUT_ACCOUNT } from "./accounts";

async function resetAccounts() {
  config({ path: [".env.local", ".env"], quiet: true });
  const url = process.env.DATABASE_URL ?? "";
  if (!/localhost|127\.0\.0\.1/.test(url))
    throw new Error("E2E reset only runs against a local database.");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 1 }) });
  try {
    for (const acc of Object.values(E2E_ACCOUNTS)) {
      await db.user.update({
        where: { email: acc.email },
        data: {
          passwordHash: await argon2.hash(acc.password, { type: argon2.argon2id }),
          mustChangePassword: false,
          failedLoginCount: 0,
          lockedUntil: null,
          isActive: true,
          twoFactorEnabled: false,
          sessions: { deleteMany: {} },
        },
      });
    }
    await db.user.upsert({
      where: { email: LOCKOUT_ACCOUNT.email },
      create: {
        email: LOCKOUT_ACCOUNT.email,
        username: LOCKOUT_ACCOUNT.login,
        name: "E2E Lockout",
        roleKey: "APPLICATOR",
        passwordHash: await argon2.hash(LOCKOUT_ACCOUNT.password, { type: argon2.argon2id }),
        mustChangePassword: false,
      },
      update: {
        failedLoginCount: 0,
        lockedUntil: null,
        isActive: true,
        sessions: { deleteMany: {} },
      },
    });
    await db.rateLimitBucket.deleteMany({});
    // A fresh pending leave for the dashboard approval test, on the applicator test login's
    // employee (SUGANOB, 202437). The teardown deletes it again.
    const emp = await db.employee.findUnique({ where: { employeeNo: "202437" } });
    const sil = await db.leaveType.findUnique({ where: { code: "SIL" } });
    if (emp && sil) {
      const start = new Date(Date.now() + 8 * 3600_000 + 2 * 86_400_000).toISOString().slice(0, 10);
      await db.leaveRequest.deleteMany({ where: { employeeId: emp.id, reason: E2E_LEAVE_REASON } });
      await db.leaveRequest.create({
        data: {
          employeeId: emp.id,
          leaveTypeId: sil.id,
          startDate: new Date(`${start}T00:00:00Z`),
          endDate: new Date(`${start}T00:00:00Z`),
          days: 1,
          reason: E2E_LEAVE_REASON,
          status: "PENDING",
        },
      });
    }
  } finally {
    await db.$disconnect();
  }
}

resetAccounts().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
