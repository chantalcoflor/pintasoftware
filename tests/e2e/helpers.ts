import { expect, type Page } from "@playwright/test";

export async function signIn(page: Page, login: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email, username or employee no.").fill(login);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Waits until the page's pathname (ignoring the query string) equals `path`. */
export async function expectPath(page: Page, path: string) {
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 90_000 }).toBe(path);
}
