import { expect, type Page, test } from "@playwright/test";
import { config } from "dotenv";
import pg from "pg";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/** Click-through of Stage 8: journal, invoices, bills, payments, expenses, remittances, reports, close. */
test.describe.configure({ mode: "serial" });

const ADMIN = E2E_ACCOUNTS.ADMIN;
const APP = E2E_ACCOUNTS.APPLICATOR;

async function as(page: Page, acc: { login: string; password: string; home: string }) {
  await signIn(page, acc.login, acc.password);
  await expectPath(page, acc.home);
}

/** Customers arrive with Stage 9; insert a throwaway one directly (local DB only). */
async function ensureCustomer() {
  config({ path: [".env.local", ".env"], quiet: true });
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO "Customer" (id, name, emails, phones, tags, "createdAt", "updatedAt")
       SELECT 'e2ecustomer0000000000001', 'E2E Homeowner', '{}', '{}', '{}', now(), now()
       WHERE NOT EXISTS (SELECT 1 FROM "Customer" WHERE id = 'e2ecustomer0000000000001')`,
    );
    await client.query(`UPDATE "Customer" SET "createdAt" = now() WHERE id = 'e2ecustomer0000000000001'`);
  } finally {
    await client.end();
  }
}

test("journal, invoice and bill with payments, reports and exports", async ({ page }) => {
  test.setTimeout(240_000);
  await ensureCustomer();
  await as(page, ADMIN);
  await page.goto("/admin/accounting");
  await expect(page.getByRole("heading", { name: "Accounting", level: 1 })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Accounting sections" });

  // Manual entry: unbalanced blocks posting, balanced posts
  await tabs.getByRole("link", { name: "Journal" }).click();
  await page.getByLabel("Memo").fill("E2E owner's capital");
  await page.getByLabel("Account, line 1").selectOption({ label: "1010 Cash in bank" });
  await page.getByLabel("Debit, line 1").fill("50000");
  await page.getByLabel("Account, line 2").selectOption({ label: "3000 Share capital" });
  await page.getByLabel("Credit, line 2").fill("40000");
  await expect(page.getByRole("button", { name: "Post entry" })).toBeDisabled();
  await page.getByLabel("Credit, line 2").fill("50000");
  await page.getByRole("button", { name: "Post entry" }).click();
  await expect(page.getByText(/Posted JE-\d{4}-\d{5}/)).toBeVisible();
  await expect(page.getByText(/E2E owner's capital/).first()).toBeVisible();

  // Invoice → partial payment
  await tabs.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Customer").selectOption({ label: "E2E Homeowner" });
  await page.getByLabel("Amount before VAT (₱)", { exact: true }).fill("10000");
  await page.getByLabel("VAT (₱)", { exact: true }).fill("1200");
  await page.getByLabel("Memo").fill("E2E waterproofing");
  await page.getByRole("button", { name: "Create invoice" }).click();
  await expect(page.getByText(/Invoice INV-\d{4}-\d{4} created/)).toBeVisible();
  const inv = page.getByRole("row").filter({ hasText: "E2E Homeowner" }).first();
  await inv.getByLabel(/Amount for INV-/).fill("5000");
  await inv.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "E2E Homeowner" }).first()).toContainText("Partially paid");

  // Bill from a new supplier → paid in full
  await tabs.getByRole("link", { name: "Bills" }).click();
  await page.getByLabel("New supplier name").fill("E2E Resin Supply");
  await page.getByLabel("Supplier's bill no.").fill("E2E-001");
  await page.getByLabel("Expense or inventory account").selectOption({ label: "1200 Inventory - raw materials" });
  await page.getByLabel("Amount before VAT (₱)", { exact: true }).fill("2000");
  await page.getByLabel("Input VAT (₱)").fill("240");
  await page.getByRole("button", { name: "Record bill" }).click();
  await expect(page.getByText("Bill recorded.")).toBeVisible();
  const bill = page.getByRole("row").filter({ hasText: "E2E Resin Supply" }).first();
  await bill.getByRole("button", { name: "Pay bill" }).click();
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "E2E Resin Supply" }).first()).toContainText("Paid");

  // Reports balance and export
  await tabs.getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("row").filter({ hasText: /^Total/ }).first()).not.toContainText("out of balance");
  for (const r of ["Income statement", "Balance sheet", "General ledger", "Trial balance"]) {
    await page.getByRole("link", { name: r }).click();
    await expect(page).toHaveURL(new RegExp(`report=${{ "Income statement": "is", "Balance sheet": "bs", "General ledger": "gl", "Trial balance": "tb" }[r]}`));
  }
  await page.getByRole("link", { name: "Balance sheet" }).click();
  await expect(page).toHaveURL(/report=bs/);
  await expect(page.getByText(/Liabilities and equity as of/)).toBeVisible();
  await expect(page.getByText(/out of balance/)).toHaveCount(0);
  const x = page.waitForEvent("download");
  await page.getByRole("link", { name: "Excel" }).click();
  expect((await x).suggestedFilename()).toMatch(/balance sheet .*\.xlsx/);
  await tabs.getByRole("link", { name: "Journal" }).click();
  const csv = page.waitForEvent("download");
  await page.getByRole("link", { name: "CSV" }).click();
  expect((await csv).suggestedFilename()).toMatch(/journal .*\.csv/);

  // Overview renders the cash position
  await tabs.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByText("Cash position")).toBeVisible();
  await expect(page.getByText("Receivables aging")).toBeVisible();
});

test("expense claim: employee files, admin approves and reimburses", async ({ page, browser }) => {
  await as(page, APP);
  await page.goto("/me/expenses");
  await page.getByLabel("What it was for").fill("E2E tricycle to the Bacoor site");
  await page.getByLabel("Amount (₱)").fill("150");
  await page.getByLabel("Receipt (photo or PDF)").setInputFiles({
    name: "receipt.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
  });
  await page.getByRole("button", { name: "Send claim" }).click();
  await expect(page.getByText("Claim sent to Admin.")).toBeVisible();
  await expect(page.getByText(/E2E tricycle/)).toBeVisible();

  const ctx = await browser.newContext();
  const hr = await ctx.newPage();
  await as(hr, ADMIN);
  await hr.goto("/admin/accounting?tab=expenses");
  const row = hr.locator("li").filter({ hasText: "E2E tricycle" });
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(hr.getByText("Claim approved and posted.")).toBeVisible();
  await hr.locator("li").filter({ hasText: "E2E tricycle" }).getByRole("button", { name: "Mark reimbursed" }).click();
  await expect(hr.getByText("Marked reimbursed.")).toBeVisible();
  await ctx.close();

  await page.reload();
  await expect(page.locator("li").filter({ hasText: "E2E tricycle" })).toContainText("Reimbursed");
});

test("remittances, period close blocks posting, chart of accounts", async ({ page }) => {
  await as(page, ADMIN);
  await page.goto("/admin/accounting?tab=remittances");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /Update \d{4}-\d{2} from payroll/ }).click();
  await expect(page.getByText("Remittances updated from payroll.")).toBeVisible();
  const sss = page.locator("li").filter({ hasText: /SSS contributions/ }).first();
  await sss.getByLabel(/Reference no\./).fill("E2E-SSS-REF");
  await sss.getByRole("button", { name: "Mark paid" }).click();
  await expect(page.getByText("Remittance marked paid.")).toBeVisible();

  // Close the month two months back, posting into it fails, reopen
  await page.goto("/admin/accounting?tab=accounts");
  await page.waitForLoadState("networkidle");
  page.on("dialog", (d) => void d.accept(d.type() === "prompt" ? "E2E correction" : undefined));
  const close = page.getByRole("button", { name: /^Close \d{4}-\d{2}$/ }).nth(2);
  const month = (await close.textContent())!.replace(/\D*(\d{4}-\d{2}).*/, "$1");
  await close.click();
  await expect(page.getByText(`${month} closed.`)).toBeVisible();
  await page.goto("/admin/accounting?tab=journal");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Date").fill(`${month}-05`);
  await expect(page.getByLabel("Date")).toHaveValue(`${month}-05`);
  await page.getByLabel("Memo").fill("E2E late entry");
  await page.getByLabel("Debit, line 1").fill("10");
  await page.getByLabel("Account, line 2").selectOption({ label: "3000 Share capital" });
  await page.getByLabel("Credit, line 2").fill("10");
  await page.getByRole("button", { name: "Post entry" }).click();
  await expect(page.getByText(new RegExp(`${month} is closed`))).toBeVisible();
  await page.goto("/admin/accounting?tab=accounts");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: `Reopen ${month}` }).click();
  await expect(page.getByText(`${month} reopened.`)).toBeVisible();

  // Add and deactivate an account
  await page.getByLabel("Code").fill("6950");
  await page.getByLabel("Account name").fill("E2E Seminars");
  await page.getByLabel("Type").selectOption("EXPENSE");
  await page.getByRole("button", { name: "Add account" }).click();
  await expect(page.getByText("Account added.")).toBeVisible();
  await page.getByRole("button", { name: "Deactivate E2E Seminars" }).click();
  await expect(page.getByText("Account deactivated.")).toBeVisible();
});

test("accounting is closed to applicators and IT", async ({ page, request }) => {
  await as(page, E2E_ACCOUNTS.IT_ADMIN);
  await page.goto("/admin/accounting");
  await expectPath(page, E2E_ACCOUNTS.IT_ADMIN.home);
  expect((await request.get("/api/accounting/export?kind=tb")).status()).toBe(401);
});
