import { expect, type Page, test } from "@playwright/test";

import { E2E_ACCOUNTS } from "./accounts";
import { clearLoginLimit, expectPath, signIn } from "./helpers";

/**
 * Click-through of Stage 1–4 features: shell (search, quick add, user menu, theme,
 * sign-out), calendar CRUD, announcements end to end, notifications, password flows.
 */
test.describe.configure({ mode: "serial" });

async function asAdmin(page: Page) {
  await signIn(page, E2E_ACCOUNTS.ADMIN.login, E2E_ACCOUNTS.ADMIN.password);
  await expectPath(page, "/admin");
}

test("shell: search, quick add, user menu, theme, sign out", async ({ page }) => {
  await asAdmin(page);

  // Ctrl+K search finds a real employee and opens the profile
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Type a name, number or page…").fill("Suganob");
  await page.getByRole("option", { name: /Suganob, Romeo/ }).click();
  await expect(page).toHaveURL(/\/admin\/hr\/employees\/c/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Suganob");

  // Search also lists pages
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Type a name, number or page…").fill("payroll");
  await page.getByRole("option", { name: /Payroll/ }).first().click();
  await expectPath(page, "/admin/payroll");

  // Quick add → New employee
  await page.getByRole("button", { name: "Quick add" }).click();
  await page.getByRole("menuitem", { name: "New employee" }).click();
  await expectPath(page, "/admin/hr/employees/new");

  // Theme toggle cycles light → dark
  const html = page.locator("html");
  const toggle = page.getByRole("button", { name: /^Theme:/ });
  for (let i = 0; i < 3 && !(await html.getAttribute("class"))?.includes("dark"); i++) await toggle.click();
  await expect(html).toHaveClass(/dark/);
  for (let i = 0; i < 3 && (await html.getAttribute("class"))?.includes("dark"); i++) await toggle.click();

  // User menu → My profile, Notifications
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("menuitem", { name: "My profile" }).click();
  await expectPath(page, "/me/profile");
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("menuitem", { name: "Notifications" }).click();
  await expectPath(page, "/notifications");

  // Sidebar collapse toggle
  await page.getByRole("main").getByRole("button", { name: "Toggle Sidebar" }).click();
  await page.getByRole("main").getByRole("button", { name: "Toggle Sidebar" }).click();

  // Sign out
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expectPath(page, "/login");
  await page.goto("/admin");
  await expectPath(page, "/login");
});

test("calendar: create, edit and delete an event", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/calendar");
  await page.getByRole("button", { name: "New event" }).first().click();
  await page.getByLabel("Title").fill("E2E planning meeting");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("E2E planning meeting").first()).toBeVisible();

  await page.getByText("E2E planning meeting").first().click();
  await page.getByLabel("Title").fill("E2E planning meeting (moved)");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("E2E planning meeting (moved)").first()).toBeVisible();

  // Filters: type chip and department select
  await page.getByRole("button", { name: "Holiday" }).click();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Filter by department").selectOption({ label: "Operations" });
  await page.getByLabel("Filter by department").selectOption({ label: "All departments" });

  // Views
  for (const v of ["Week", "Day", "List", "Month"]) await page.getByRole("button", { name: v, exact: true }).click();

  await page.getByText("E2E planning meeting (moved)").first().click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("E2E planning meeting (moved)")).toHaveCount(0);

  // iCal subscribe link
  await page.getByRole("button", { name: /Subscribe/ }).click();
  await page.getByRole("button", { name: "Create my link" }).click();
  await expect(page.getByLabel("Your private calendar link")).toHaveValue(/\/api\/calendar\/feed\//, { timeout: 30_000 });
});

test("announcements: post, notify, acknowledge, receipts", async ({ page, browser }) => {
  await asAdmin(page);
  await page.getByRole("button", { name: "Post announcement" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill("E2E safety reminder");
  await dialog.getByLabel("Message").fill("Wear **PPE** at every site.");
  await dialog.getByText("More options").click();
  await dialog.getByText("Require acknowledgement").click();
  await dialog.getByRole("button", { name: "Post announcement" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("E2E safety reminder").first()).toBeVisible();

  // The applicator gets a notification and acknowledges it
  const ctx = await browser.newContext();
  const app = await ctx.newPage();
  await signIn(app, E2E_ACCOUNTS.APPLICATOR.login, E2E_ACCOUNTS.APPLICATOR.password);
  await expectPath(app, "/me");
  await app.getByRole("button", { name: /Notifications, \d+ unread/ }).click();
  await expect(app.getByText("E2E safety reminder").first()).toBeVisible();
  await app.keyboard.press("Escape");
  await app.goto("/announcements");
  await app.getByRole("link", { name: "E2E safety reminder" }).first().click();
  await app.getByRole("button", { name: "Acknowledge" }).click();
  await expect(app.getByText("Acknowledged").first()).toBeVisible({ timeout: 30_000 });
  await ctx.close();

  // Admin sees the read receipt
  await page.goto("/announcements");
  await page.getByRole("link", { name: "E2E safety reminder" }).first().click();
  await page.getByRole("link", { name: "Read receipts" }).click();
  await expect(page).toHaveURL(/\/receipts/, { timeout: 60_000 });
  await expect(page.getByText(/Suganob/).first()).toBeVisible({ timeout: 30_000 });
});

test("password flows: forgot password page and the change-password form", async ({ page }) => {
  await clearLoginLimit();
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Forgot password" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email, username or employee no.").fill("engineering");
  await page.getByRole("button", { name: /Send reset link/ }).click();
  await expect(page.getByRole("status")).toContainText("If that account exists");

  await signIn(page, E2E_ACCOUNTS.ENGINEERING.login, E2E_ACCOUNTS.ENGINEERING.password);
  await expectPath(page, "/engineering");
  await page.goto("/change-password");
  await page.getByLabel("Current password").fill("wrong-password");
  await page.getByLabel("New password", { exact: true }).fill("short");
  await page.getByLabel("Repeat new password").fill("short");
  await page.getByRole("button", { name: /Save password/ }).click();
  await expect(page.locator('form [role="alert"]')).toBeVisible();
});
