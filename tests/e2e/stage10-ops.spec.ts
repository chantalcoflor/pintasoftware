import { expect, type Page, test } from "@playwright/test";
import { config } from "dotenv";
import pg from "pg";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/** Click-through of Stage 10: inventory, purchasing, production, inspection, quotation, job, field report. */
test.describe.configure({ mode: "serial" });

const ENG = E2E_ACCOUNTS.ENGINEERING;
const RUN = Date.now().toString().slice(-5);

async function as(page: Page, acc: { login: string; password: string; home: string }) {
  await signIn(page, acc.login, acc.password);
  await expectPath(page, acc.home);
}

async function go(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

/** The catalog arrives from the website sync; insert a throwaway product and customer (local DB only). */
async function seedCatalog() {
  config({ path: [".env.local", ".env"], quiet: true });
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query(
      `INSERT INTO "Product" (id, "websiteId", code, slug, name, unit, "coverageSqmPerUnit", colors, "updatedAt") VALUES ($1,$1,'E2E-RP','e2e-rp-${RUN}','E2E Roofing Paint','gal',30,'[{"name":"White","hex":"#ffffff"}]'::jsonb, now()) ON CONFLICT DO NOTHING`,
      [`e2eprod${RUN}`],
    );
    await c.query(`INSERT INTO "ProductVariant" (id, "websiteId", "productId", sku, kind, name, unit, "priceCentavos", "updatedAt") VALUES ($1,$1,$2,'E2E-RP-WHT-${RUN}','WHITE','E2E Roofing Paint white','gal',110000, now()) ON CONFLICT DO NOTHING`, [`e2evar${RUN}`, `e2eprod${RUN}`]);
    await c.query(`INSERT INTO "Customer" (id, name, emails, phones, tags, "updatedAt") VALUES ($1,'E2E Ops Customer','{}','{+639170000000}','{}', now()) ON CONFLICT DO NOTHING`, [`e2ecust${RUN}`]);
  } finally {
    await c.end();
  }
}

test("inventory and purchasing: items, PO approve → receive → bill, movements", async ({ page }) => {
  test.setTimeout(240_000);
  await seedCatalog();
  await as(page, ENG);
  await go(page, "/engineering/inventory");
  for (const [type, sku, name, cost, reorder] of [
    ["RAW", `E2E-RESIN-${RUN}`, "E2E Acrylic resin", "100", "2"],
    ["FINISHED", `E2E-FG-${RUN}`, "E2E Roofing Paint white (finished)", "0", "0"],
  ] as const) {
    await page.getByRole("combobox", { name: /^Type/ }).selectOption(type);
    await page.getByLabel(/^SKU/).fill(sku);
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Unit", { exact: true }).fill(type === "RAW" ? "kg" : "gal");
    await page.getByLabel("Reorder point").fill(reorder);
    await page.getByLabel(/Standard cost/).fill(cost);
    await page.getByRole("button", { name: "Add item" }).click();
    await expect(page.getByText("Item added.")).toBeVisible();
  }
  const tabs = page.getByRole("navigation", { name: "Inventory sections" });
  await tabs.getByRole("link", { name: "Suppliers" }).click();
  await expect(page).toHaveURL(/tab=suppliers/);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name", { exact: true }).fill(`E2E Chem Supply ${RUN}`);
  await page.getByRole("button", { name: "Add supplier" }).click();
  await expect(page.getByText("Supplier added.")).toBeVisible();

  await tabs.getByRole("link", { name: "Purchase orders" }).click();
  await expect(page).toHaveURL(/tab=purchasing/);
  await page.waitForLoadState("networkidle");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Supplier").selectOption({ label: `E2E Chem Supply ${RUN}` });
  await page.getByRole("button", { name: "Line" }).click();
  await page.getByLabel("PO item 1").selectOption({ label: `E2E-RESIN-${RUN} · E2E Acrylic resin` });
  await page.getByLabel("PO quantity 1").fill("10");
  await page.getByLabel("PO unit cost 1").fill("100");
  await page.getByRole("button", { name: "Create purchase order" }).click();
  await expect(page.getByText(/Purchase order PO-\d{4}-\d{4} created/)).toBeVisible();
  const po = page.locator("div.rounded-lg").filter({ hasText: `E2E Chem Supply ${RUN}` }).first();
  await po.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved.")).toBeVisible();
  const popup = page.waitForEvent("popup");
  await page.locator("div.rounded-lg").filter({ hasText: `E2E Chem Supply ${RUN}` }).first().getByRole("button", { name: "PDF" }).click();
  await (await popup).close();
  await page.locator("div.rounded-lg").filter({ hasText: `E2E Chem Supply ${RUN}` }).first().getByLabel(/^Receive E2E Acrylic resin/).fill("6");
  await page.locator("div.rounded-lg").filter({ hasText: `E2E Chem Supply ${RUN}` }).first().getByRole("button", { name: "Receive" }).click();
  await expect(page.getByText("Received into the plant warehouse.")).toBeVisible();
  await expect(page.locator("div.rounded-lg").filter({ hasText: `E2E Chem Supply ${RUN}` }).first()).toContainText("Partially received");
  await page.locator("div.rounded-lg").filter({ hasText: `E2E Chem Supply ${RUN}` }).first().getByLabel(/^Receive E2E Acrylic resin/).fill("4");
  await page.locator("div.rounded-lg").filter({ hasText: `E2E Chem Supply ${RUN}` }).first().getByRole("button", { name: "Receive" }).click();
  await expect(page.locator("div.rounded-lg").filter({ hasText: `E2E Chem Supply ${RUN}` }).first()).toContainText("Received", { timeout: 30_000 });
  await page.locator("div.rounded-lg").filter({ hasText: `E2E Chem Supply ${RUN}` }).first().getByLabel(/Supplier bill no/).fill(`E2E-SI-${RUN}`);
  await page.locator("div.rounded-lg").filter({ hasText: `E2E Chem Supply ${RUN}` }).first().getByRole("button", { name: "Bill to accounting" }).click();
  await expect(page.getByText("Billed to accounting.")).toBeVisible();

  // Movements: negative stock is refused; transfer to the truck; adjust with a reason
  await tabs.getByRole("link", { name: "Movements" }).click();
  await expect(page).toHaveURL(/tab=movements/);
  await page.waitForLoadState("networkidle");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Item").selectOption({ label: `E2E-RESIN-${RUN} · E2E Acrylic resin` });
  await page.getByLabel("Quantity").fill("100");
  await page.getByRole("button", { name: "Post movement" }).click();
  await expect(page.getByText(/would go negative/)).toBeVisible();
  await page.getByLabel("Quantity").fill("2");
  await page.getByRole("button", { name: "Post movement" }).click();
  await expect(page.getByText("Transferred.")).toBeVisible();
  await page.getByLabel("Movement").selectOption("adjust");
  await page.getByLabel(/Change/).fill("-1");
  await page.getByLabel("Reason").fill("E2E spilled during transfer");
  await page.getByRole("button", { name: "Post movement" }).click();
  await expect(page.getByText("Adjusted.")).toBeVisible();
  await expect(page.getByRole("cell", { name: /E2E spilled/ })).toBeVisible();

  // Count: 7 → 6.5 at the plant (variance posts)
  await tabs.getByRole("link", { name: "Stock count" }).click();
  await expect(page).toHaveURL(/tab=count/);
  await page.waitForLoadState("networkidle");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Counted: E2E-RESIN-" + RUN + " · E2E Acrylic resin").fill("6.5");
  await expect(page.getByRole("cell", { name: "-0.5" })).toBeVisible();
  await page.getByRole("button", { name: "Post count" }).click();
  await expect(page.getByText(/Count posted: 1 item/)).toBeVisible();
});

test("production: formula, batch, QC and output to finished goods", async ({ page }) => {
  await as(page, ENG);
  await go(page, "/engineering/production?tab=formulas");
  await page.getByRole("combobox", { name: /^Product/ }).selectOption({ label: "E2E-RP E2E Roofing Paint" });
  await page.getByLabel("Batch size (output units)").fill("10");
  await page.getByRole("button", { name: "Raw material" }).click();
  await page.getByLabel("Raw material 1", { exact: true }).selectOption({ label: `E2E-RESIN-${RUN} · E2E Acrylic resin` });
  await page.getByLabel("Quantity per batch 1").fill("5");
  await page.getByRole("button", { name: "Save formula" }).click();
  await expect(page.getByText("Formula saved.")).toBeVisible();
  await go(page, "/engineering/production?tab=batches");
  await page.getByRole("combobox", { name: /^Formula/ }).selectOption({ index: 0 });
  await page.getByRole("combobox", { name: /^Output item/ }).selectOption({ label: `E2E-FG-${RUN} · E2E Roofing Paint white (finished)` });
  await page.getByLabel("Planned quantity").fill("4");
  await page.getByRole("button", { name: "Plan batch" }).click();
  await expect(page.getByText(/Batch B-\d{8}-\d{2} planned/)).toBeVisible();
  const batch = page.locator("div.rounded-lg").filter({ hasText: "E2E Roofing Paint" }).first();
  await batch.getByRole("button", { name: /^Start B-/ }).click();
  await expect(page.getByText("Started; materials issued.")).toBeVisible();
  await page.locator("div.rounded-lg").filter({ hasText: "E2E Roofing Paint" }).first().getByLabel(/^Result for B-/).fill("85 KU");
  await page.locator("div.rounded-lg").filter({ hasText: "E2E Roofing Paint" }).first().getByRole("button", { name: "Pass" }).click();
  await expect(page.getByText("QC recorded.")).toBeVisible();
  await page.locator("div.rounded-lg").filter({ hasText: "E2E Roofing Paint" }).first().getByLabel(/^Output quantity for B-/).fill("4");
  await page.locator("div.rounded-lg").filter({ hasText: "E2E Roofing Paint" }).first().getByRole("button", { name: "Complete batch" }).click();
  await expect(page.getByText("Completed; finished goods received.")).toBeVisible();
  await go(page, "/engineering/production?tab=demand");
  await expect(page.getByText(/What to make next/)).toBeVisible();
});

test("inspection → quotation → job order → field reports → completion", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await as(page, ENG);
  await go(page, "/engineering/inspections");
  await page.getByLabel("Customer").selectOption({ label: "E2E Ops Customer" });
  await page.getByLabel("Site address").fill("E2E Lot 5, Naic, Cavite");
  await page.getByRole("button", { name: "Schedule inspection" }).click();
  await expect(page.getByText(/Inspection INS-\d{4}-\d{4} scheduled/)).toBeVisible();
  await page.getByRole("row").filter({ hasText: "E2E Ops Customer" }).first().getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("INS-");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Surface").selectOption("concrete-roof");
  await page.getByLabel("Measured area (m²)").fill("120");
  await page.getByRole("button", { name: "Suggest paint system" }).click();
  await expect(page.getByLabel("Product, step 1")).toHaveValue("C-DPS101");
  await page.getByLabel("Note: Cracks").fill("Hairline cracks near the drain");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Inspection saved.")).toBeVisible();
  // Photo and signature
  await page.getByLabel("Photo").setInputFiles({ name: "roof.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
  await page.getByLabel("Caption").fill("Drain area");
  await page.getByRole("button", { name: "Add photo" }).click();
  await expect(page.getByText("Photo added.")).toBeVisible();
  const pad = page.getByRole("img", { name: /Signature pad/ });
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 80, { steps: 5 });
  await page.mouse.move(box.x + 220, box.y + 30, { steps: 5 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Save signature" }).click();
  await expect(page.getByText("Signature saved.")).toBeVisible();
  const rep = page.waitForEvent("download");
  await page.getByRole("link", { name: /Inspection report/ }).click();
  expect((await rep).suggestedFilename()).toMatch(/Inspection report INS-.*\.pdf/);

  // Quotation from the inspection: coverage helper 120 m² × 2 coats ÷ 30 = 8 gal
  await page.getByRole("link", { name: "Create quotation" }).click();
  await expect(page.getByRole("heading", { name: "New quotation" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Add a product").selectOption({ index: [...(await page.getByLabel("Add a product").locator("option").allTextContents())].findIndex((t) => t.includes("E2E Roofing Paint")) });
  const qtyBox = page.getByLabel(/^Quantity, line \d+$/).last();
  await expect(qtyBox).toHaveValue("8");
  const priceBox = page.getByLabel(/^Unit price, line \d+$/).last();
  await priceBox.fill("1000");
  await expect(page.getByLabel(/Reason for the price change/)).toBeVisible();
  await page.getByLabel(/Reason for the price change/).fill("E2E volume price");
  await page.getByRole("button", { name: "Application per m²" }).click();
  await page.getByLabel(/^Unit price, line \d+$/).last().fill("150");
  await page.getByRole("button", { name: "Save quotation" }).click();
  await expect(page.getByText(/Quotation QTN-\d{8}-\d{4} saved/)).toBeVisible();
  await expect(page).toHaveURL(/\/engineering\/quotations\/c/, { timeout: 60_000 });
  const pdf = page.waitForEvent("download");
  await page.getByRole("link", { name: "PDF" }).click();
  expect((await pdf).suggestedFilename()).toMatch(/Quotation QTN-.*\.pdf/);
  await page.getByRole("button", { name: "Mark sent" }).click();
  await expect(page.getByText(/Marked sent/)).toBeVisible();
  await page.getByRole("button", { name: "Accepted" }).click();
  await expect(page.getByText("Accepted; the lead is won.")).toBeVisible();
  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Create job order" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("New job order from QTN-");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Create job order" }).click();
  await expect(page).toHaveURL(/\/engineering\/jobs\/c/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText("JO-");
  await page.waitForLoadState("networkidle");

  // Crew, start, Engineering's field report with a material from the truck
  await page.getByRole("checkbox", { name: /Suganob, Romeo/ }).check();
  await page.getByRole("button", { name: "Save crew" }).click();
  await expect(page.getByText(/Crew saved/)).toBeVisible();
  await page.getByRole("button", { name: "Start / resume" }).click();
  await expect(page.getByText("Job updated.")).toBeVisible();
  await page.getByLabel("Progress (%)").fill("40");
  await page.getByLabel("m² done, coat 1").fill("120");
  await page.getByRole("button", { name: "Material" }).click();
  await page.getByLabel("Quantity used, material 1").fill("0.5");
  await page.getByRole("button", { name: "Submit report" }).click();
  await expect(page.getByText("Report saved.")).toBeVisible();
  await expect(page.getByText(/coat 1: 120 m²/)).toBeVisible();
  await page.getByLabel("Other cost").fill("E2E scaffolding rental");
  await page.getByLabel("Amount (₱)").fill("1500");
  await page.getByRole("button", { name: "Add cost" }).click();
  await expect(page.getByText("Cost added.")).toBeVisible();
  await expect(page.getByText(/Margin/)).toBeVisible();
  const jobUrl = page.url();

  // The applicator sees the job on their phone and files a report
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const app = await ctx.newPage();
  await as(app, E2E_ACCOUNTS.APPLICATOR);
  await go(app, "/me/jobs");
  await app.getByRole("link", { name: /JO-\d{4}-\d{4}/ }).first().click();
  await app.waitForLoadState("networkidle");
  await app.getByLabel("Progress (%)").fill("70");
  await app.getByLabel("Issues on site").fill("E2E rain stopped work at 2 PM");
  await app.getByRole("button", { name: "Submit report" }).click();
  await expect(app.getByText("Report saved.")).toBeVisible();
  await ctx.close();

  // Complete with warranty and invoice
  await go(page, jobUrl);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Complete job" }).click();
  await expect(page.getByText("Job completed and invoiced.")).toBeVisible();
  await expect(page.getByText(/Warranty 5 year/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Invoice INV-/)).toBeVisible();
});

test("board and week views; IT can't open engineering", async ({ page }) => {
  await seedCatalog();
  await as(page, ENG);
  await go(page, "/engineering/jobs");
  await expect(page.getByRole("region", { name: "done jobs" })).toBeVisible();
  await page.getByRole("navigation", { name: "Job views" }).getByRole("link", { name: "Crew week" }).click();
  await expect(page.getByText(/Week of/)).toBeVisible();
  await go(page, "/engineering/customers");
  await page.getByLabel("Search customers").fill("E2E Ops");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("E2E Ops Customer")).toBeVisible();
  await page.context().clearCookies();
  await as(page, E2E_ACCOUNTS.IT_ADMIN);
  await page.goto("/engineering/inventory");
  await expectPath(page, E2E_ACCOUNTS.IT_ADMIN.home);
});
