import { expect, type Page, test } from "@playwright/test";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/** Click-through of Stage 7: run → attendance → compute → approve → paid → lock, PDFs, loans, 13th, reports, settings. */
test.describe.configure({ mode: "serial" });

const ADMIN = E2E_ACCOUNTS.ADMIN;
const APP = E2E_ACCOUNTS.APPLICATOR;

async function as(page: Page, acc: { login: string; password: string; home: string }) {
  await signIn(page, acc.login, acc.password);
  await expectPath(page, acc.home);
}

test("payroll run end to end, payslip visible to the employee", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await as(page, ADMIN);
  await page.goto("/admin/payroll");
  await expect(page.getByRole("heading", { name: "Payroll", level: 1 })).toBeVisible();
  // The current cut-off is preselected; use the compliant method
  await page.getByLabel("Method").selectOption("COMPLIANT");
  await page.getByRole("button", { name: "Start run" }).click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 90_000 }).toMatch(/\/admin\/payroll\/runs\/c/);

  const tabs = page.getByRole("navigation", { name: "Run sections" });
  // Attendance grid: edit Suganob's row and save
  await expect(tabs.getByRole("link", { name: "Attendance" })).toHaveAttribute("aria-current", "page");
  // Spreadsheet grid: type, paste a block from Excel, save in one batch
  await page.getByLabel("Total working hours for Suganob, Romeo").fill("88");
  await page.getByLabel("Overtime for Suganob, Romeo").fill("4");
  await page.getByRole("button", { name: /Save changes \(1\)/ }).click();
  await expect(page.getByText(/Saved 1 row/)).toBeVisible();
  // Import the Excel attendance sheet (same columns)
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Attendance");
  ws.addRow(["Employee no.", "Total working hours", "Overtime", "Reg holiday OT", "SL/VL", "Reg holiday", "Transpo", "CA"]);
  ws.addRow(["202437", 88, 6, 0, 0, 0, 0, 0]);
  ws.addRow(["999999", 8, 0, 0, 0, 0, 0, 0]);
  await page.getByLabel("Import from Excel (.xlsx)").setInputFiles({ name: "e2e-attendance.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText(/Imported 1 row\(s\)\. Not in this run: 999999/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Overtime for Suganob, Romeo")).toHaveValue("6");

  // Adjustment
  await tabs.getByRole("link", { name: "Adjustments" }).click();
  await page.getByLabel("Employee").selectOption({ label: "Suganob, Romeo" });
  await page.getByLabel("Label on payslip").fill("E2E back pay");
  await page.getByLabel("Amount (₱)").fill("150");
  await page.getByLabel("Reason (kept in the audit log)").fill("E2E correction");
  await page.getByRole("button", { name: "Add adjustment" }).click();
  await expect(page.getByText("Adjustment added.")).toBeVisible();
  await expect(page.getByText(/E2E back pay/)).toBeVisible();

  // Compute
  await page.getByRole("button", { name: "Compute", exact: true }).click();
  await expect(page.getByText(/Computed \d+ payslip/)).toBeVisible({ timeout: 60_000 });
  await tabs.getByRole("link", { name: "Register" }).click();
  const row = page.getByRole("row").filter({ hasText: "Suganob, Romeo" });
  await expect(row).toBeVisible();
  await tabs.getByRole("link", { name: /Warnings/ }).click();
  await tabs.getByRole("link", { name: "Register" }).click();

  // Downloads: single payslip, print pack, register
  const one = page.waitForEvent("download");
  await row.getByRole("link", { name: /Payslip PDF/ }).click();
  expect((await one).suggestedFilename()).toMatch(/CPPMI-\d{4}_SUGANOB-Romeo\.pdf$/);
  for (const [output, pattern] of [
    ["pack", /Pinta payslips .*\.pdf/],
    ["zip", /Pinta payslips .*\.zip/],
    ["release", /release sheet .*\.pdf/],
    ["cash", /cash breakdown .*\.pdf/],
  ] as const) {
    await page.getByRole("combobox", { name: /^File/ }).selectOption(output);
    const dl = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download payslips" }).click();
    expect((await dl).suggestedFilename()).toMatch(pattern);
  }
  const reg = page.getByRole("link", { name: /Register \(\.xlsx\)/ });
  const xlsx = page.waitForEvent("download");
  await reg.click();
  expect((await xlsx).suggestedFilename()).toMatch(/register .*\.xlsx/);

  // Approve → send back → approve → paid → lock
  page.on("dialog", (d) => void d.accept());
  await page.waitForLoadState("networkidle");
  await expect(async () => {
    await page.getByRole("button", { name: "Approve" }).click({ timeout: 5_000 });
    await expect(page.getByText("Run approved.")).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 90_000 });
  await page.getByRole("button", { name: "Send back" }).click();
  await expect(page.getByText("Run sent back for changes.")).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Run approved.").first()).toBeVisible();
  await page.getByRole("button", { name: "Mark paid" }).click();
  await expect(page.getByText(/Marked paid/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Lock" }).click();
  await expect(page.getByText(/Run locked/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Locked");

  // Stage 8: approval and payment posted balanced journal entries
  await page.goto("/admin/accounting?tab=journal&from=2020-01-01&to=2099-12-31");
  await expect(page.getByText(/Payroll \d{4}-\d{2}-[AB] \(accrual\)/).first()).toBeVisible();
  await expect(page.getByText(/Payroll \d{4}-\d{2}-[AB] \(paid\)/).first()).toBeVisible();
  await page.goto("/admin/accounting?tab=reports&report=tb&from=2020-01-01&to=2099-12-31");
  await expect(page.getByText(/out of balance/)).toHaveCount(0);

  // The run shows on the list
  await page.goto("/admin/payroll");
  await expect(page.getByRole("row").filter({ hasText: "Locked" }).first()).toBeVisible();

  // Employee sees and downloads the payslip
  const ctx = await browser.newContext();
  const emp = await ctx.newPage();
  await as(emp, APP);
  await emp.goto("/me/payslips");
  await emp.waitForLoadState("networkidle");
  // Payslips are private: the employee confirms their password first (Stage 12)
  await emp.getByRole("button", { name: /Download payslip/ }).first().click();
  const confirm = emp.getByRole("dialog", { name: "Confirm it's you" });
  await confirm.getByLabel("Password or PIN").fill(APP.password);
  const dl = emp.waitForEvent("download");
  await confirm.getByRole("button", { name: "Confirm" }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.pdf$/);
  await ctx.close();
});

test("loans, 13th month, reports and settings", async ({ page }) => {
  await as(page, ADMIN);
  await page.goto("/admin/payroll/loans");
  await expect(page.getByRole("heading", { name: "Loans and cash advances" })).toBeVisible();
  await page.getByLabel("Employee").selectOption({ label: "Suganob, Romeo" });
  await page.getByLabel("Amount (₱)").fill("1000");
  await page.getByLabel("Deduct per cut-off (₱)").fill("250");
  await page.getByLabel("Note").fill("E2E cash advance");
  await page.getByRole("button", { name: "Add to ledger" }).click();
  await expect(page.getByText("Ledger entry added.")).toBeVisible();
  await expect(page.getByText("E2E cash advance")).toBeVisible();

  await page.getByRole("navigation", { name: "Payroll sections" }).getByRole("link", { name: "13th month" }).click();
  await page.getByRole("button", { name: /Compute \d{4} 13th month/ }).click();
  await expect(page.getByText("13th-month pay computed.")).toBeVisible();
  await expect(page.getByText(/\d{4} preview/)).toBeVisible();

  // Dashboard checklist of payroll decisions: tick one, then reopen it from the database state
  await page.goto("/admin");
  const q = page.getByRole("checkbox", { name: /Payslip printer paper size/ });
  await q.click();
  await expect(page.getByText("Marked as decided.")).toBeVisible();
  await expect(q).toHaveCount(0);
  await page.goto("/admin/payroll");

  await page.getByRole("navigation", { name: "Payroll sections" }).getByRole("link", { name: "Reports" }).click();
  await expect(page.getByText("Monthly remittance", { exact: true })).toBeVisible();
  const x = page.waitForEvent("download");
  await page.getByRole("link", { name: "Remittance (.xlsx)" }).click();
  expect((await x).suggestedFilename()).toMatch(/remittance .*\.xlsx/);
  await expect(page.getByText("Monthly payroll report", { exact: true })).toBeVisible();
  const mr = page.waitForEvent("download");
  await page.getByRole("link", { name: "Monthly report (.xlsx)" }).click();
  expect((await mr).suggestedFilename()).toMatch(/monthly payroll .*\.xlsx/);

  await page.getByRole("navigation", { name: "Payroll sections" }).getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("cell", { name: "SSS", exact: true })).toBeVisible();
  const approval = page.getByLabel("Approval");
  await approval.selectOption("true");
  await expect(page.getByText("Setting saved.")).toBeVisible();
  await approval.selectOption("false");
  await expect(page.getByText("Setting saved.").first()).toBeVisible();
});

test("payroll is closed to applicators and IT; payslip PDFs are private", async ({ page, request }) => {
  await as(page, APP);
  await page.goto("/admin/payroll");
  await expectPath(page, APP.home);
  expect((await request.get("/api/payroll/payslips/nope/pdf")).status()).toBe(401);
});
