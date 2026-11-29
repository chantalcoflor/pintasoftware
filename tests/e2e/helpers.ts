import { expect, type Page } from "@playwright/test";
import { config } from "dotenv";
import pg from "pg";

/**
 * The login limiter allows 30 sign-ins per IP per 15 minutes; a full e2e run signs in more
 * often than that from 127.0.0.1. Clear the local bucket before each sign-in (local DB only).
 * A short-lived connection: the local Prisma dev database copes badly with idle extra clients.
 */
export async function clearLoginLimit() {
  config({ path: [".env.local", ".env"], quiet: true });
  const url = process.env.DATABASE_URL ?? "";
  if (!/localhost|127\.0\.0\.1/.test(url)) return;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`DELETE FROM "RateLimitBucket" WHERE key LIKE 'login:%' OR key LIKE 'forgot:%'`);
  } finally {
    await client.end();
  }
}

export async function signIn(page: Page, login: string, password: string) {
  await clearLoginLimit();
  await page.goto("/login");
  await page.getByLabel("Email, username or employee no.").fill(login);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Waits until the page's pathname (ignoring the query string) equals `path`. */
export async function expectPath(page: Page, path: string) {
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 90_000 }).toBe(path);
}
