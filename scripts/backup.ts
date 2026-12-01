/**
 * Nightly backup: pg_dump (custom format) of DATABASE_URL into BACKUP_DIR, then records the
 * time in the "ops.lastBackupAt" setting shown on IT → System health.
 *
 * Usage: npx tsx scripts/backup.ts          (needs pg_dump on PATH, same major as the server)
 * Upload the file to object storage afterwards (see docs/pinta/ops.md). Backups contain
 * personal data: keep BACKUP_DIR outside the repo or in the gitignored storage/ folder.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { config } from "dotenv";
import { Client } from "pg";

config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const dir = resolve(process.env.BACKUP_DIR ?? join("storage", "backups"));
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = join(dir, `pinta-${stamp}.dump`);
  const r = spawnSync("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--file=${file}`, url], { stdio: "inherit" });
  if (r.error) throw new Error(`pg_dump could not start: ${r.error.message}. Install the PostgreSQL client tools.`);
  if (r.status !== 0) throw new Error(`pg_dump exited with ${r.status}.`);
  const size = statSync(file).size;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    const value = JSON.stringify(new Date().toISOString());
    await db.query(
      `INSERT INTO "Setting" (key, value, "updatedAt") VALUES ('ops.lastBackupAt', $1::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`,
      [value],
    );
  } finally {
    await db.end();
  }
  console.log(`Backup written: ${file} (${(size / 1024 / 1024).toFixed(1)} MB)`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
