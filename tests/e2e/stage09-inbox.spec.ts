import { createHmac, randomUUID } from "node:crypto";

import { expect, type APIRequestContext, type Page, test } from "@playwright/test";
import { config } from "dotenv";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/** Click-through of Stage 9: signed website webhooks → leads, inbox, orders; inbox actions; ops. */
test.describe.configure({ mode: "serial" });

config({ path: [".env.local", ".env"], quiet: true });
const SECRET = process.env.WEBSITE_WEBHOOK_SECRET ?? "";
const RUN = Date.now().toString().slice(-6);
const REF = `INS-E2E-${RUN}`;
const ORDER = `CPPMI-E2E-${RUN}`;

async function as(page: Page, acc: { login: string; password: string; home: string }) {
  await signIn(page, acc.login, acc.password);
  await expectPath(page, acc.home);
}

function sign(body: string, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac("sha256", SECRET).update(`${t}.${body}`).digest("hex")}`;
}

async function sendEvent(request: APIRequestContext, event: string, data: object, id = randomUUID(), sig?: string) {
  const body = JSON.stringify({ id, event, apiVersion: "2026-11-27", occurredAt: new Date().toISOString(), data });
  return request.post("/api/integrations/website/webhook", {
    data: body,
    headers: { "Content-Type": "application/json", "X-CPPMI-Event": event, "X-CPPMI-Delivery": id, "X-CPPMI-Signature": sig ?? sign(body) },
  });
}

const now = new Date().toISOString();
const lead = {
  id: `lead-${RUN}`,
  reference: REF,
  type: "SITE_INSPECTION",
  status: "NEW",
  createdAt: now,
  updatedAt: now,
  contact: { name: "E2E Maria Santos", company: null, email: `e2e-maria-${RUN}@example.com`, phone: "0917 555 0101" },
  message: "Roof deck leaks near the drain",
  inspection: { projectAddress: "Naic, Cavite", projectType: "Roof deck waterproofing", approxAreaSqm: 120, preferredDate: "2026-12-14" },
  quoteItems: [],
  dealerApplication: null,
  uploads: [],
};

function order(paymentStatus: string, status = "PENDING_PAYMENT") {
  return {
    id: `order-${RUN}`,
    orderNumber: ORDER,
    status,
    paymentStatus,
    paymentMethod: "BANK_TRANSFER",
    fulfillment: "DELIVERY",
    createdAt: now,
    updatedAt: new Date().toISOString(),
    paidAt: paymentStatus === "PAID" ? new Date().toISOString() : null,
    customer: { name: "E2E Juan dela Cruz", company: null, email: `e2e-juan-${RUN}@example.com`, phone: "+639171234567", type: "HOMEOWNER", tin: null },
    delivery: { province: { code: "0402100000", name: "Cavite" }, city: { name: "Naic" }, street: "Lot 1 Blk 2" },
    items: [{ productCode: "C-RP100", productName: "Roofing Paint", variantKind: "CUSTOM", colorName: "SM Blue", unit: "gal", quantity: 4, unitPriceCentavos: 110000, lineTotalCentavos: 440000 }],
    amounts: { subtotalCentavos: 440000, deliveryFeeCentavos: 50000, discountCentavos: 0, vatMode: "INCLUSIVE", vatRateBps: 1200, vatCentavos: 52500, totalCentavos: 490000 },
    uploads: paymentStatus === "AWAITING_VERIFICATION" ? [{ id: `upl-${RUN}`, kind: "PROOF_OF_PAYMENT", mimeType: "image/jpeg", originalName: "receipt.jpg" }] : [],
  };
}

test("website webhooks: signature, staleness and idempotency", async ({ request }) => {
  test.skip(!SECRET, "WEBSITE_WEBHOOK_SECRET isn't set in .env.local");
  const id = randomUUID();
  const first = await sendEvent(request, "lead.inspection_requested", { lead }, id);
  expect(first.status()).toBe(200);
  expect(await first.json()).toMatchObject({ ok: true, duplicate: false });
  const again = await sendEvent(request, "lead.inspection_requested", { lead }, id);
  expect(await again.json()).toMatchObject({ ok: true, duplicate: true });
  // Tampered and stale
  expect((await sendEvent(request, "lead.contact_received", { lead }, randomUUID(), "t=1,v1=00")).status()).toBe(401);
  const body = JSON.stringify({ id: "x", event: "lead.contact_received", data: {} });
  const stale = await request.post("/api/integrations/website/webhook", { data: body, headers: { "Content-Type": "application/json", "X-CPPMI-Signature": sign(body, Math.floor(Date.now() / 1000) - 600) } });
  expect(stale.status()).toBe(401);
  // Orders: created → proof uploaded
  expect((await sendEvent(request, "order.created", { order: order("UNPAID") })).status()).toBe(200);
  expect((await sendEvent(request, "order.payment_proof_uploaded", { order: order("AWAITING_VERIFICATION") })).status()).toBe(200);
  // Meta verification refuses when WhatsApp isn't configured
  expect((await request.get("/api/integrations/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1")).status()).toBe(403);
});

test("engineering works the inquiry in the inbox and pipeline", async ({ page }) => {
  test.skip(!SECRET, "WEBSITE_WEBHOOK_SECRET isn't set in .env.local");
  test.setTimeout(240_000);
  await as(page, E2E_ACCOUNTS.ENGINEERING);
  await page.goto("/engineering/inbox?f=open");
  const item = page.getByRole("link", { name: /E2E Maria Santos/ }).first();
  await expect(item).toBeVisible({ timeout: 30_000 });
  await item.click();
  await expect(page.getByRole("heading", { level: 2 })).toContainText("E2E Maria Santos");
  await expect(page.getByText("Roof deck leaks near the drain").first()).toBeVisible();
  await expect(page.getByText(`Lead ${REF}`)).toBeVisible();
  await page.waitForLoadState("networkidle");

  // Internal note (email isn't connected locally, so the composer is notes-only)
  await page.getByRole("textbox", { name: /^(Internal note|Reply)$/ }).fill("E2E called the customer, site visit next week");
  await page.getByRole("button", { name: /^(Add note|Send)$/ }).click();
  await expect(page.getByText(/Note added|Sent/).first()).toBeVisible();
  await expect(page.getByRole("list", { name: "Messages" }).getByText("E2E called the customer, site visit next week")).toBeVisible();

  // Lead status → Contacted, book the inspection
  await page.getByLabel("Lead status").selectOption("CONTACTED");
  await expect(page.getByText("Moved to contacted.")).toBeVisible();
  await page.getByRole("button", { name: "Book inspection" }).click();
  await expect(page.getByText(/Inspection INS-\d{4}-\d{4} booked/)).toBeVisible();

  // Assign, snooze, reopen, close
  await page.getByLabel("Assigned to").selectOption({ index: 1 });
  await expect(page.getByText("Assigned.")).toBeVisible();
  await page.getByRole("button", { name: "Snooze 1 day" }).click();
  await expect(page.getByText("Snoozed.")).toBeVisible();
  await page.getByRole("button", { name: "Reopen", exact: true }).click();
  await expect(page.getByText("Reopened.")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByText("Closed.")).toBeVisible();

  // Filters and search
  for (const f of ["Unassigned", "Mine", "Snoozed", "Closed"]) {
    await page.getByRole("navigation", { name: "Inbox filters" }).getByRole("link", { name: new RegExp(`^${f}`) }).click();
    await expect(page.getByRole("navigation", { name: "Inbox filters" }).getByRole("link", { name: new RegExp(`^${f}`) })).toHaveAttribute("aria-current", "page");
  }
  await page.getByLabel("Search conversations").fill("Maria");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByRole("link", { name: /E2E Maria Santos/ }).first()).toBeVisible();

  // Log a walk-in
  await page.getByRole("button", { name: "Log a call" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Name").fill("E2E Walk-in Pedro");
  await dlg.getByLabel("Mobile or landline").fill("0918 000 0000");
  await dlg.getByLabel("What they need").fill("Asked about elastomeric paint for a 2-storey house");
  await dlg.getByLabel(/Walk-in/).check();
  await dlg.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByText("Call logged.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toContainText("E2E Walk-in Pedro", { timeout: 30_000 });

  // Pipeline board, list and sources
  await page.goto("/engineering/leads");
  await expect(page.getByRole("region", { name: "contacted leads" }).getByText("E2E Maria Santos")).toBeVisible();
  await page.getByLabel("Estimated value for E2E Maria Santos (₱)").fill("85000");
  await page.getByLabel("Estimated value for E2E Maria Santos (₱)").blur();
  await page.getByRole("navigation", { name: "Lead views" }).getByRole("link", { name: "List" }).click();
  await expect(page.getByRole("cell", { name: REF })).toBeVisible();
  await page.getByRole("navigation", { name: "Lead views" }).getByRole("link", { name: "Sources" }).click();
  await expect(page.getByRole("cell", { name: "Website" })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Walk-in/ })).toBeVisible();
});

test("inbox settings: canned reply and assignment rule", async ({ page }) => {
  await as(page, E2E_ACCOUNTS.ENGINEERING);
  await page.goto("/engineering/inbox/settings");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Title").fill("E2E schedule");
  await page.getByLabel(/^Text/).fill("Hi {{firstName}}, we can visit on Tuesday. Ref {{reference}}.");
  await page.getByRole("button", { name: "Add canned reply" }).click();
  await expect(page.getByText("Canned reply added.")).toBeVisible();
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Add rule" }).click();
  await expect(page.getByText("Rule added.")).toBeVisible();
  await page.getByRole("button", { name: "Remove rule" }).first().click();
  await expect(page.getByText("Rule removed.")).toBeVisible();
  await page.getByRole("button", { name: "Remove E2E schedule" }).click();
  await expect(page.getByText("Removed.")).toBeVisible();
});

test("orders: proof task for Admin, paid order posts to the ledger", async ({ page, request }) => {
  test.skip(!SECRET, "WEBSITE_WEBHOOK_SECRET isn't set in .env.local");
  await as(page, E2E_ACCOUNTS.ADMIN);
  await page.goto("/engineering/orders?pay=verify");
  await expect(page.getByRole("link", { name: ORDER })).toBeVisible();
  await page.getByRole("link", { name: ORDER }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(ORDER);
  await expect(page.getByText(/Connect the website API/).first()).toBeVisible();
  await expect(page.getByText("Proof of payment (receipt.jpg)")).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByText(`Verify bank transfer: ${ORDER}`)).toBeVisible();
  // The website confirms payment → ledger entry with the website's VAT
  expect((await sendEvent(request, "order.paid", { order: order("PAID", "PAID") })).status()).toBe(200);
  await page.goto("/admin/accounting?tab=journal&from=2020-01-01&to=2099-12-31");
  await expect(page.getByText(`Website order ${ORDER} paid`)).toBeVisible({ timeout: 30_000 });
});

test("IT sees integration health; applicators can't open the inbox", async ({ page }) => {
  await as(page, E2E_ACCOUNTS.IT_ADMIN);
  await page.goto("/it/integrations");
  await expect(page.getByRole("heading", { name: "Integrations", level: 1 })).toBeVisible();
  await expect(page.getByText(/Website webhooks · connected/)).toBeVisible();
  await page.getByRole("button", { name: "Process pending webhooks" }).click();
  await expect(page.getByText(/Done:/)).toBeVisible();
  const ctx = page.context();
  await ctx.clearCookies();
  await as(page, E2E_ACCOUNTS.APPLICATOR);
  await page.goto("/engineering/inbox");
  await expectPath(page, E2E_ACCOUNTS.APPLICATOR.home);
});
