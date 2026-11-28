/**
 * Run by tests/e2e/global-setup.ts via tsx: puts the four development accounts back into a known
 * state (seed password, no forced change, unlocked, signed out). Local DB only.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import argon2 from "argon2";
import { config } from "dotenv";

import { PrismaClient } from "../../src/generated/prisma/client";

import { E2E_ACCOUNTS } from "./accounts";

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
    await db.rateLimitBucket.deleteMany({});
  } finally {
    await db.$disconnect();
  }
}

resetAccounts().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
