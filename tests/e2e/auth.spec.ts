import { expect, test } from "@playwright/test";

import { expectPath, signIn } from "./helpers";
import { E2E_ACCOUNTS, LOCKOUT_ACCOUNT } from "./accounts";

test.describe.configure({ mode: "serial" });

for (const [role, acc] of Object.entries(E2E_ACCOUNTS)) {
  test(`${role} signs in and lands on ${acc.home}`, async ({ page }) => {
    await signIn(page, acc.login, acc.password);
    await expectPath(page, acc.home);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
}

test("signed-out users are sent to login with ?next", async ({ page }) => {
  await page.goto("/admin/hr/employees");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Fhr%2Femployees/);
});

test("an applicator cannot open /admin/payroll", async ({ page }) => {
  const acc = E2E_ACCOUNTS.APPLICATOR;
  await signIn(page, acc.login, acc.password);
  await expectPath(page, "/me");
  await page.goto("/admin/payroll");
  await expectPath(page, "/me");
  await expect(page.getByText("You don't have access to that page.")).toBeVisible();
});

test("wrong password shows a generic error", async ({ page }) => {
  await signIn(page, "engineering", "not-the-password");
  await expect(page.locator('form [role="alert"]')).toContainText("Wrong login or password.");
});

test("five failed attempts lock the account", async ({ page }) => {
  for (let i = 0; i < 5; i++) {
    await signIn(page, LOCKOUT_ACCOUNT.login, `wrong-password-${i}`);
    await expect(page.locator('form [role="alert"]')).toBeVisible();
  }
  await expect(page.locator('form [role="alert"]')).toContainText("locked");
  await signIn(page, LOCKOUT_ACCOUNT.login, LOCKOUT_ACCOUNT.password);
  await expect(page.locator('form [role="alert"]')).toContainText("locked");
});
