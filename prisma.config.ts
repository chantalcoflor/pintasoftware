import { config } from "dotenv";
import { defineConfig, env } from "prisma/config";

// Same precedence as Next.js: .env.local overrides .env
config({ path: [".env.local", ".env"], quiet: true });

/**
 * Safety: `prisma migrate dev` wipes the shadow database. On the local `prisma dev` server
 * every database name is the SAME database, so a shadow URL on the same host and port as
 * DATABASE_URL would erase the dev data (this happened on 2026-12-01). Refuse that setup.
 */
function shadowUrl(): string | undefined {
  const shadow = process.env.SHADOW_DATABASE_URL;
  if (!shadow) return undefined;
  const main = process.env.DATABASE_URL;
  if (main) {
    const a = new URL(main);
    const b = new URL(shadow);
    if (a.hostname === b.hostname && a.port === b.port) {
      throw new Error("SHADOW_DATABASE_URL points at the same server as DATABASE_URL. On `prisma dev` that is the same database and `migrate dev` would erase it. Unset SHADOW_DATABASE_URL and use `prisma migrate diff` + `prisma db execute` (see README).");
    }
  }
  return shadow;
}

export default defineConfig({
  // Multi-file schema: one .prisma file per module in prisma/schema/
  schema: "prisma/schema",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
    // Optional shadow DB for `migrate dev`, only on a DIFFERENT server (see shadowUrl above).
    ...(shadowUrl() ? { shadowDatabaseUrl: env("SHADOW_DATABASE_URL") } : {}),
  },
});
