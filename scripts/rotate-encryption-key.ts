/**
 * Re-encrypts every field protected by DATA_ENCRYPTION_KEY with a new key, in one transaction:
 * government IDs and bank accounts (Employee), pending bank changes (ProfileChangeRequest),
 * 2FA secrets (User) and integration secrets (Setting secret.*). Every value is decrypted with
 * the old key and checked again after re-encryption; any failure rolls everything back.
 *
 *   OLD_DATA_ENCRYPTION_KEY=<current> NEW_DATA_ENCRYPTION_KEY=<new> npm run keys:rotate -- [--apply]
 *
 * Without --apply it only checks that every value decrypts with the old key (a dry run).
 * Afterwards: set DATA_ENCRYPTION_KEY to the new key in the host's environment, redeploy, and
 * keep the old key in the password manager until the next backup has been taken and restored.
 * Generate a key: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { config } from "dotenv";

import { PrismaClient } from "../src/generated/prisma/client";
import { reencryptField } from "../src/lib/crypto";

config({ path: [".env.local", ".env"], quiet: true });

/** The key as base64, checked to be 32 bytes (the format src/lib/crypto.ts takes). */
function key(name: string) {
  const raw = process.env[name];
  if (!raw) throw new Error(`${name} is not set.`);
  if (Buffer.from(raw, "base64").length !== 32) throw new Error(`${name} must decode to 32 bytes.`);
  return raw;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const oldKey = key("OLD_DATA_ENCRYPTION_KEY");
  const newKey = key("NEW_DATA_ENCRYPTION_KEY");
  if (oldKey === newKey) throw new Error("The new key is the same as the old one.");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL!, max: 1 }) });
  // The app's own cipher (versioned AES-256-GCM), so the format can never drift
  const rotate = (b: Uint8Array) => reencryptField(b, oldKey, newKey);
  let count = 0;
  try {
    await db.$transaction(
      async (tx) => {
        const fields = ["tinEnc", "sssEnc", "philhealthEnc", "pagibigEnc", "bankAccountEnc"] as const;
        for (const e of await tx.employee.findMany({ select: { id: true, tinEnc: true, sssEnc: true, philhealthEnc: true, pagibigEnc: true, bankAccountEnc: true } })) {
          const data: Record<string, Uint8Array> = {};
          for (const f of fields) if (e[f]) data[f] = rotate(e[f]!);
          if (Object.keys(data).length) {
            count += Object.keys(data).length;
            if (apply) await tx.employee.update({ where: { id: e.id }, data });
          }
        }
        for (const u of await tx.user.findMany({ where: { twoFactorSecret: { not: null } }, select: { id: true, twoFactorSecret: true } })) {
          const v = rotate(u.twoFactorSecret!);
          count++;
          if (apply) await tx.user.update({ where: { id: u.id }, data: { twoFactorSecret: v } });
        }
        for (const s of await tx.setting.findMany({ where: { key: { startsWith: "secret." } } })) {
          const enc = (s.value as { enc?: string }).enc;
          if (!enc) continue;
          const v = Buffer.from(rotate(Buffer.from(enc, "base64"))).toString("base64");
          count++;
          if (apply) await tx.setting.update({ where: { key: s.key }, data: { value: { enc: v } } });
        }
        for (const r of await tx.profileChangeRequest.findMany({ where: { status: "PENDING" } })) {
          const ch = r.changes as Record<string, string>;
          if (!ch.bankAccount) continue;
          const v = Buffer.from(rotate(Buffer.from(ch.bankAccount, "base64"))).toString("base64");
          count++;
          if (apply) await tx.profileChangeRequest.update({ where: { id: r.id }, data: { changes: { ...ch, bankAccount: v } } });
        }
      },
      { timeout: 300_000, maxWait: 10_000 },
    );
    console.log(apply ? `Re-encrypted ${count} value(s). Now set DATA_ENCRYPTION_KEY to the new key and redeploy.` : `Dry run: ${count} value(s) decrypt with the old key. Run again with --apply.`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
