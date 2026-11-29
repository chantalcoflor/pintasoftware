import { expect, type Page, test } from "@playwright/test";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/** Click-through of Stage 6: leave filing/approval/cancel, attendance, requests, kiosk, import. */
test.describe.configure({ mode: "serial" });

const APP = E2E_ACCOUNTS.APPLICATOR;
const ADMIN = E2E_ACCOUNTS.ADMIN;

/** Next Monday (Manila) as YYYY-MM-DD, plus `extra` days. */
function nextMonday(extra = 0): string {
  const now = new Date(Date.now() + 8 * 3600_000);
  const dow = now.getUTCDay();
  const add = ((8 - dow) % 7 || 7) + extra;
  return new Date(now.getTime() + add * 86_400_000).toISOString().slice(0, 10);
}

async function as(page: Page, acc: { login: string; password: string; home: string }) {
  await signIn(page, acc.login, acc.password);
  await expectPath(page, acc.home);
}

test("file leave with a live preview, cancel it, file again, HR approves", async ({ page, browser }) => {
  await as(page, APP);
  await page.goto("/me/leave/new");
  await page.getByLabel("Leave type").selectOption({ label: "Service incentive leave" });
  // Mon–Sun spans a Sunday rest day → 6 days charged… balance is small, so use Mon–Tue
  await page.getByLabel("First day").fill(nextMonday());
  await page.getByLabel("Last day").fill(nextMonday(6));
  await expect(page.getByText(/Not counted \(rest day or holiday\)/)).toBeVisible();
  // Insufficient balance blocks the button (SUGANOB used all 9 SIL days in 2026 per the leave sheet)
  const sixDays = page.getByText(/^\d+ days?$/);
  await expect(sixDays).toBeVisible();
  // Leave without pay never runs out
  await page.getByLabel("Leave type").selectOption({ label: "Leave without pay" });
  // A week later, clear of the pending E2E leave that the reset script puts on today+2
  await page.getByLabel("First day").fill(nextMonday(7));
  await page.getByLabel("Last day").fill(nextMonday(8));
  // Mon–Tue: 2 days, or 1 if Monday is a holiday (e.g. Bonifacio Day)
  await expect(page.getByText(/^[12] days?$/)).toBeVisible();
  await page.getByLabel("Reason").fill("E2E family errand");
  await page.getByRole("button", { name: "File leave" }).click();
  await expectPath(page, "/me/leave");
  const row = page.getByRole("row").filter({ hasText: "Leave without pay" }).first();
  await expect(row).toContainText("Pending");
  page.once("dialog", (d) => void d.accept());
  await row.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("row").filter({ hasText: "Leave without pay" }).first()).toContainText("Cancelled");

  // Half day
  await page.goto("/me/leave/new");
  await page.getByLabel("Leave type").selectOption({ label: "Leave without pay" });
  await page.getByLabel("First day").fill(nextMonday(9));
  await page.getByLabel("Last day").fill(nextMonday(9));
  await page.getByLabel("Half day").selectOption("AM");
  await expect(page.getByText("0.5 days")).toBeVisible();
  await page.getByLabel("Reason").fill("E2E clinic visit");
  await page.getByRole("button", { name: "File leave" }).click();
  await expectPath(page, "/me/leave");

  // HR approves from /admin/leave
  const ctx = await browser.newContext();
  const hr = await ctx.newPage();
  await as(hr, ADMIN);
  await hr.goto("/admin/leave");
  const pending = hr.getByRole("row").filter({ hasText: "E2E clinic visit" });
  await pending.getByRole("button", { name: /Approve/ }).click();
  await expect(hr.getByText("Leave approved.")).toBeVisible();
  for (const t of ["Team calendar", "Balances", "Reports", "Pending"]) {
    const tabs = hr.getByRole("navigation", { name: "Leave sections" });
    await tabs.getByRole("link", { name: t, exact: true }).click();
    await expect(tabs.getByRole("link", { name: t, exact: true })).toHaveAttribute("aria-current", "page");
  }
  await hr.getByRole("navigation", { name: "Leave sections" }).getByRole("link", { name: "Team calendar", exact: true }).click();
  await expect(hr.getByText(/Suganob/).first()).toBeVisible();
  await ctx.close();

  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: "0.5" }).first()).toContainText("Approved");
});

test("attendance: clock in/out, requests, HR decisions, kiosk", async ({ page, browser }) => {
  await as(page, APP);
  await page.goto("/me/attendance");
  await page.getByRole("button", { name: /Clock in/ }).click();
  await expect(page.getByText(/Clocked in at/)).toBeVisible();
  await page.getByRole("button", { name: /Clock out/ }).click();
  await expect(page.getByText(/Clocked out at/)).toBeVisible();

  // Overtime request
  await page.getByRole("tab", { name: "Overtime" }).click();
  await page.getByLabel("Reason").fill("E2E pour finishing at the SM site");
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("Request sent for approval.")).toBeVisible();
  // Missed punch
  await page.getByRole("tab", { name: "Missed punch" }).click();
  await page.getByLabel("Reason").fill("E2E phone battery died");
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("Request sent for approval.").first()).toBeVisible();
  // Official business and schedule change
  await page.getByRole("tab", { name: "Official business" }).click();
  await page.getByLabel("Where").fill("E2E Bacoor site");
  await page.getByLabel("Purpose").fill("Inspection");
  await page.getByRole("button", { name: "Send for approval" }).click();
  await page.getByRole("tab", { name: "Schedule change" }).click();
  await page.getByLabel("Reason").fill("E2E early start");
  await page.getByRole("button", { name: "Send for approval" }).click();
  // Kiosk PIN
  await page.getByLabel("New 4-digit PIN").fill("4821");
  await page.getByRole("button", { name: "Save PIN" }).click();
  await expect(page.getByText("Kiosk PIN saved.")).toBeVisible();

  // HR side
  const ctx = await browser.newContext();
  const hr = await ctx.newPage();
  await as(hr, ADMIN);
  await hr.goto("/admin/attendance");
  await expect(hr.getByText(/Suganob, Romeo/).first()).toBeVisible(); // today board
  const sections = hr.getByRole("navigation", { name: "Attendance sections" });
  await sections.getByRole("link", { name: "Requests", exact: true }).click();
  const ot = hr.locator("li").filter({ hasText: "E2E pour finishing" });
  await ot.getByRole("button", { name: /Approve/ }).click();
  await expect(hr.getByText("Approved.").first()).toBeVisible();
  hr.once("dialog", (d) => void d.accept("E2E no proof"));
  await hr.locator("li").filter({ hasText: "E2E phone battery" }).getByRole("button", { name: /Reject/ }).click();
  await expect(hr.getByText("Rejected.").first()).toBeVisible();

  // Timesheets: rebuild today and see the grid
  await sections.getByRole("link", { name: "Timesheets", exact: true }).click();
  await hr.getByRole("button", { name: /Rebuild/ }).click();
  await expect(hr.getByText(/timesheet\(s\) rebuilt/)).toBeVisible({ timeout: 45_000 });
  await expect(hr.getByRole("cell", { name: /Suganob, Romeo/ })).toBeVisible();
  await hr.getByRole("link", { name: /→$/ }).click();
  await hr.getByRole("link", { name: /^←/ }).click();

  // Biometric import
  await sections.getByRole("link", { name: "Biometric import", exact: true }).click();
  const day = new Date(Date.now() + 8 * 3600_000 - 2 * 86_400_000).toISOString().slice(0, 10);
  const csv = `EmpNo,DateTime\n202437,${day} 07:02\n202437,${day} 16:05\n999999,${day} 07:00\n`;
  await hr.getByLabel("CSV from the biometric device").setInputFiles({ name: "e2e-bio.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await hr.getByLabel("Employee no. column").fill("EmpNo");
  await hr.getByLabel("Date and time column").fill("DateTime");
  await hr.getByRole("button", { name: "Import punches" }).click();
  await expect(hr.getByText(/2 punch\(es\) imported/)).toBeVisible();
  await expect(hr.getByText(/Unknown employee no.: 999999/)).toBeVisible();

  // Kiosk: register this browser, then punch with employee no. + PIN
  await sections.getByRole("link", { name: "Kiosk", exact: true }).click();
  await hr.getByLabel("Register this device as a kiosk").fill("E2E gate tablet");
  const popup = hr.waitForEvent("popup");
  await hr.getByRole("button", { name: "Register and open kiosk" }).click();
  const kiosk = await popup;
  await kiosk.getByLabel("Employee number").fill("202437");
  await kiosk.getByLabel("PIN").fill("0000");
  await kiosk.getByRole("button", { name: /Clock in \/ out/ }).click();
  await expect(kiosk.getByRole("status")).toContainText("Wrong employee number or PIN");
  await kiosk.getByLabel("Employee number").fill("202437");
  await kiosk.getByLabel("PIN").fill("4821");
  await kiosk.getByRole("button", { name: /Clock in \/ out/ }).click();
  await expect(kiosk.getByRole("status")).toContainText("Romeo Suganob");
  await kiosk.close();
  await hr.reload();
  await expect(hr.getByText(/E2E gate tablet/)).toBeVisible();
  await hr.getByRole("button", { name: "Revoke" }).first().click();
  await expect(hr.getByText("Kiosk revoked.")).toBeVisible();
  await ctx.close();
});

test("kiosk without a registered device is refused; cron needs the secret", async ({ page, request }) => {
  await page.goto("/kiosk");
  await page.getByLabel("Employee number").fill("202437");
  await page.getByLabel("PIN").fill("4821");
  await page.getByRole("button", { name: /Clock in \/ out/ }).click();
  await expect(page.getByRole("status")).toContainText("isn't registered");
  expect((await request.get("/api/cron/timesheets")).status()).toBe(401);
});
