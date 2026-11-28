/**
 * Run after the suite (global teardown): removes the throwaway test leave and puts the
 * development logins back to "must change password at first sign-in". Local DB only.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { config } from "dotenv";

import { PrismaClient } from "../../src/generated/prisma/client";

import { E2E_ACCOUNTS, E2E_LEAVE_REASON, LOCKOUT_ACCOUNT } from "./accounts";

async function restore() {
  config({ path: [".env.local", ".env"], quiet: true });
  const url = process.env.DATABASE_URL ?? "";
  if (!/localhost|127\.0\.0\.1/.test(url))
    throw new Error("E2E restore only runs against a local database.");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 1 }) });
  try {
    const leaves = await db.leaveRequest.findMany({ where: { reason: E2E_LEAVE_REASON } });
    for (const l of leaves) {
      if (l.status === "APPROVED") {
        await db.leaveBalance.updateMany({
          where: {
            employeeId: l.employeeId,
            leaveTypeId: l.leaveTypeId,
            year: l.startDate.getUTCFullYear(),
          },
          data: { used: { decrement: l.days } },
        });
      }
    }
    await db.leaveRequest.deleteMany({ where: { reason: E2E_LEAVE_REASON } });
    await db.user.updateMany({
      where: { email: { in: Object.values(E2E_ACCOUNTS).map((a) => a.email) } },
      data: { mustChangePassword: true },
    });
    await db.user.deleteMany({ where: { email: LOCKOUT_ACCOUNT.email } });
    await db.session.deleteMany({});
  } finally {
    await db.$disconnect();
  }
}

restore().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
