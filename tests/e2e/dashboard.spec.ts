import { expect, test } from "@playwright/test";

import { E2E_ACCOUNTS, E2E_LEAVE_REASON } from "./accounts";
import { expectPath, signIn } from "./helpers";

test("ADMIN approves a leave from the dashboard and it appears on the calendar", async ({
  page,
}) => {
  const acc = E2E_ACCOUNTS.ADMIN;
  await signIn(page, acc.login, acc.password);
  await expectPath(page, "/admin");

  const row = page.locator("#approvals li").filter({ hasText: E2E_LEAVE_REASON });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Suganob, Romeo");
  await row.getByRole("button", { name: /Approve/ }).click();
  await expect(page.getByText("Leave approved.")).toBeVisible();
  await expect(page.locator("#approvals li").filter({ hasText: E2E_LEAVE_REASON })).toHaveCount(0);

  await page.goto("/calendar");
  await page.getByRole("button", { name: /^list$/i }).click();
  await expect(page.getByText(/Romeo Suganob/).first()).toBeVisible();
});

test("every role sees its dashboard", async ({ page }) => {
  for (const acc of Object.values(E2E_ACCOUNTS)) {
    await page.context().clearCookies();
    await signIn(page, acc.login, acc.password);
    await expectPath(page, acc.home);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      /Good (morning|afternoon|evening)/,
    );
  }
});
