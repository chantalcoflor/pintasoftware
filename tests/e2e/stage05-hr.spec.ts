import { expect, type Page, test } from "@playwright/test";

import { config } from "dotenv";
import pg from "pg";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/** Click-through of every Stage 5 HR feature. Records created here start with "E2E". */
test.describe.configure({ mode: "serial" });

const STAMP = Date.now().toString().slice(-6);
const NEW_LAST = `E2Etest${STAMP}`;

async function sql(text: string, values: unknown[] = []) {
  config({ path: [".env.local", ".env"], quiet: true });
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(text, values)).rows;
  } finally {
    await c.end();
  }
}
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

async function asAdmin(page: Page) {
  await signIn(page, E2E_ACCOUNTS.ADMIN.login, E2E_ACCOUNTS.ADMIN.password);
  await expectPath(page, "/admin");
}

test("employee list: tabs, search, filters, columns, views, export", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/hr/employees");
  await expect(page.getByRole("link", { name: /All active\s*23/ })).toBeVisible();
  for (const t of ["Regular", "Probationary", "Contractual / project", "Separated", "All active"]) {
    await page.getByRole("link", { name: new RegExp(`^${t.replace("/", "\\/")}`) }).click();
    await expect(page.getByRole("link", { name: new RegExp(`^${t.replace("/", "\\/")}`) })).toHaveAttribute("aria-current", "page");
  }
  await page.getByLabel("Search employees").fill("flor");
  await expect(page.getByText(/^\d+ of 23 shown$/)).toContainText("7 of 23");
  await page.getByLabel("Search employees").fill("");
  await page.getByLabel("Department").selectOption({ label: "Officers" });
  await expect(page.getByText("3 of 23 shown")).toBeVisible();
  await page.getByLabel("Department").selectOption({ label: "All departments" });
  await page.getByLabel("Field crew").selectOption({ label: "Field applicators" });
  await expect(page.getByText(/of 23 shown/)).not.toContainText("23 of 23");
  await page.getByLabel("Field crew").selectOption({ label: "Field and office" });

  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Supervisor" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("columnheader", { name: /Supervisor/ })).toBeVisible();
  await page.getByRole("button", { name: /^Employee/ }).click(); // sort

  page.once("dialog", (d) => void d.accept("E2E view"));
  await page.getByRole("button", { name: "Views" }).click();
  await page.getByRole("menuitem", { name: "Save current view…" }).click();
  await page.getByRole("button", { name: "Views" }).click();
  await expect(page.getByRole("menuitem", { name: "E2E view" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Clear saved views" }).click();

  await page.getByRole("button", { name: "Export" }).click();
  const xlsx = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Excel (.xlsx)" }).click();
  expect((await xlsx).suggestedFilename()).toMatch(/pinta-employees-.*\.xlsx/);
  await page.getByRole("button", { name: "Export" }).click();
  const csv = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "CSV" }).click();
  expect((await csv).suggestedFilename()).toMatch(/\.csv$/);

  await page.getByRole("link", { name: "Org chart" }).click();
  await expect(page.getByRole("heading", { name: "Org chart" })).toBeVisible();
});

test("add employee wizard → profile actions → separate → delete", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/hr/employees/new");
  // 1 Personal
  await page.getByLabel("Last name").fill(NEW_LAST);
  await page.getByLabel("First name").fill("Mario");
  await page.getByLabel("Mobile").fill("0917 123 4567");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  // 2 Employment
  await page.getByLabel("Department").selectOption({ label: "Operations" });
  await page.getByLabel("Position").selectOption({ label: "Applicator" });
  await page.getByLabel("Probation ends").fill("2099-01-01");
  await expect(page.getByText(/six months/).first()).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText(/six months/).first()).toBeVisible(); // blocked
  await page.getByLabel("Probation ends").fill("");
  await page.getByText("Field crew (works at client sites)").click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  // 3 Compensation: below-minimum warning
  await page.getByLabel(/Rate per hour/).fill("50");
  await expect(page.getByText(/below the minimum wage/)).toBeVisible();
  await page.getByLabel(/Rate per hour/).fill("80");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  // 4 Government IDs
  await page.getByLabel("SSS number").fill("34-1234567-8");
  await page.getByLabel("Bank account number").fill("001234567890");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  // 5 Documents → 6 Account
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("Login email").fill(`e2e-${STAMP}@pinta.cppmi.local`);
  await page.getByRole("button", { name: "Add employee" }).click();
  await expect(page.getByText(/is in Pinta/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Temporary password/)).toBeVisible();
  await page.getByRole("link", { name: "Open 201 file" }).click();
  await expect(page).toHaveURL(/\/admin\/hr\/employees\/c/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(NEW_LAST, { timeout: 30_000 });
  const profileUrl = page.url().split("?")[0]!;
  // The new hire is ready for payroll (pay profile from the wizard's rate) and has leave balances
  const [pp] = await sql(`SELECT p."payBasis", p."hourlyRateCentavos" FROM "PayProfile" p JOIN "Employee" e ON e.id = p."employeeId" WHERE e."lastName" = $1`, [NEW_LAST]);
  expect(pp).toEqual({ payBasis: "HOURLY", hourlyRateCentavos: 8000 });
  expect((await sql(`SELECT count(*)::int AS n FROM "LeaveBalance" b JOIN "Employee" e ON e.id = b."employeeId" WHERE e."lastName" = $1`, [NEW_LAST]))[0].n).toBeGreaterThan(0);

  // 201 upload + delete
  await page.getByLabel(/^File/).setInputFiles({ name: "contract.pdf", mimeType: "application/pdf", buffer: PDF });
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("contract.pdf")).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Remove document" }).first().click();
  await expect(page.getByText("contract.pdf")).toHaveCount(0);
  // Rejects a non-PDF disguised as PDF
  await page.getByLabel(/^File/).setInputFiles({ name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText(/Only PDF, JPG/)).toBeVisible();

  // Overview: onboarding task, reveal sensitive
  await page.goto(`${profileUrl}?tab=overview`);
  await page.getByText("Sign employment contract").click();
  await expect(page.getByRole("checkbox", { name: "Sign employment contract" })).toBeChecked({ timeout: 30_000 });
  await page.getByRole("button", { name: /Reveal/ }).click();
  await expect(page.getByText("34-1234567-8")).toBeVisible();

  // Every tab renders
  for (const t of ["201 file", "Employment history", "Attendance", "Leave", "Payroll", "Assets issued", "Evaluations", "Notes", "Overview"]) {
    const tabs = page.getByRole("navigation", { name: "Profile sections" });
    await tabs.getByRole("link", { name: t, exact: true }).click();
    await expect(tabs.getByRole("link", { name: t, exact: true })).toHaveAttribute("aria-current", "page");
  }

  // Evaluation (all criteria scored)
  await page.getByRole("navigation", { name: "Profile sections" }).getByRole("link", { name: "Evaluations", exact: true }).click();
  await expect(page.getByRole("radiogroup").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  for (const group of await page.getByRole("radiogroup").all()) {
    const four = group.getByRole("radio", { name: "4" });
    await expect(async () => {
      await four.click();
      await expect(four).toBeChecked({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  }
  await page.getByRole("button", { name: "Save evaluation" }).click();
  await expect(page.getByText(/Month 3 evaluation/)).toBeVisible();

  // Change position with reason
  await page.getByRole("button", { name: /Change status, position or pay/ }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Position").selectOption({ label: "Leadman · Operations" });
  await dlg.getByLabel("Reason").fill("E2E promotion");
  await dlg.getByRole("button", { name: "Save change" }).click();
  await expect(page.getByRole("heading", { level: 1 }).locator("..")).toContainText("Leadman");

  // Regularize → notice in 201
  await page.getByRole("button", { name: /^Regularize$/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Regularize" }).click();
  await expect(page.getByText("Regular", { exact: true }).first()).toBeVisible();
  await page.goto(`${profileUrl}?tab=documents`);
  await expect(page.getByText("Notice of Regularization").first()).toBeVisible();

  // COE generation opens the PDF
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Certificate of Employment" }).click();
  await page.getByLabel("Purpose").fill("bank loan");
  // Headless Chromium downloads PDFs rather than showing them, so watch the file request
  const fileResponse = page.context().waitForEvent("response", { predicate: (r) => r.url().includes("/api/files/"), timeout: 60_000 });
  await page.getByRole("button", { name: "Generate PDF" }).click();
  const res = await fileResponse;
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/pdf");
  for (const p of page.context().pages()) if (p !== page) await p.close();

  // Separate
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /Separate employee/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Separate" }).click();
  await expect(page.getByText(/Resigned/).first()).toBeVisible();
  // Separated today: the login is off at once
  await expect.poll(async () => (await sql(`SELECT u."isActive" FROM "User" u JOIN "Employee" e ON e.id = u."employeeId" WHERE e."lastName" = $1`, [NEW_LAST]))[0]?.isActive).toBe(false);

  // Hard delete (no payroll history) after typing the number
  const no = (await page.locator("p span.font-mono").first().innerText()).trim();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /Delete record/ }).click();
  await page.getByLabel("Employee number").fill(no);
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await expectPath(page, "/admin/hr/employees");
});

test("import: template, preview with errors, import valid rows", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/hr/import");
  const tpl = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download template" }).click();
  expect((await tpl).suggestedFilename()).toBe("pinta-employee-import-template.xlsx");
  const csv = [
    "Last name,First name,Department,Position,Status,Date hired,Pay basis,Rate (PHP),Field crew",
    `E2Eimport${STAMP},Ana,Operations,Applicator,Regular,2024-01-10,Hourly,75,Yes`,
    `E2Ebad${STAMP},Ben,Accounting,,Regular,2024-01-10,Weekly,1,No`,
  ].join("\n");
  await page.getByLabel(/File \(.csv or .xlsx\)/).setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText(/Unknown department/)).toBeVisible();
  await page.getByRole("button", { name: "Import 1 employee" }).click();
  await expect(page.getByText(/1 employee imported/)).toBeVisible({ timeout: 30_000 });
});

test("templates, change requests, COE request, crew list, cron auth", async ({ page, browser, request }) => {
  await asAdmin(page);
  await page.goto("/admin/hr/templates");
  const coe = page.getByLabel("Certificate of Employment");
  await coe.fill(`${await coe.inputValue()}\n\nE2E extra line.`);
  await page.getByRole("button", { name: "Save template" }).first().click();
  await expect(page.getByText("Template saved.")).toBeVisible();
  await page.getByRole("button", { name: "Reset to default" }).first().click();
  await expect(page.getByText("Reset to the default text.")).toBeVisible();
  await expect(page.getByLabel("Certificate of Employment")).not.toHaveValue(/E2E extra line/);

  // Employee requests a change and a COE
  const ctx = await browser.newContext();
  const me = await ctx.newPage();
  await signIn(me, E2E_ACCOUNTS.APPLICATOR.login, E2E_ACCOUNTS.APPLICATOR.password);
  await expectPath(me, "/me");
  await me.goto("/me/profile");
  await me.getByLabel("Mobile").fill("0918 000 1111");
  await me.getByLabel("Note to HR (optional)").fill("E2E new number");
  await me.getByRole("button", { name: "Send to HR for approval" }).click();
  await expect(me.getByText("Sent to HR for approval.")).toBeVisible();
  await me.getByLabel("What is it for?").fill("E2E visa");
  await me.getByRole("button", { name: "Request COE" }).click();
  await expect(me.getByText(/Request sent to HR/)).toBeVisible();
  await ctx.close();

  // Admin approves the change
  await page.goto("/admin/hr/requests");
  const card = page.locator("[data-slot='card']").filter({ hasText: "E2E new number" }).first();
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved and applied.")).toBeVisible();

  // Engineering sees the field crew (no salaries)
  const eng = await browser.newContext();
  const ep = await eng.newPage();
  await signIn(ep, E2E_ACCOUNTS.ENGINEERING.login, E2E_ACCOUNTS.ENGINEERING.password);
  await expectPath(ep, "/engineering");
  await ep.goto("/engineering/crew");
  await expect(ep.getByText("Suganob, Romeo")).toBeVisible();
  await expect(ep.getByText(/₱/)).toHaveCount(0);
  await ep.goto("/admin/hr/employees");
  await expectPath(ep, "/engineering"); // no access to the HR area
  await eng.close();

  // Daily HR job requires the cron secret
  expect((await request.get("/api/cron/hr-daily")).status()).toBe(401);
});
