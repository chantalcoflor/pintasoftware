import { expect, type Page, test } from "@playwright/test";
import { config } from "dotenv";
import pg from "pg";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/** Click-through of Stage 12 on a 360 px phone over throttled 3G: the installable employee app. */
test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => isMobile, "Runs its own 360 px phone viewport in the desktop project.");
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, permissions: ["notifications"] });

const APP = E2E_ACCOUNTS.APPLICATOR;
const RUN = Date.now().toString().slice(-5);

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

/** Regular 3G as Chrome DevTools defines it: 750 kb/s down, 250 kb/s up, 100 ms latency. */
async function throttle3g(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 100, downloadThroughput: (750 * 1024) / 8, uploadThroughput: (250 * 1024) / 8 });
}

async function asApplicator(page: Page) {
  await signIn(page, APP.login, APP.password);
  await expectPath(page, APP.home);
  await page.waitForLoadState("networkidle");
}

/** A throwaway job for the applicator today (local DB only). */
async function seedJob() {
  const [emp] = await sql(`SELECT "employeeId" FROM "User" WHERE email = $1`, [APP.email]);
  await sql(`INSERT INTO "Customer" (id, name, emails, phones, tags, "updatedAt") VALUES ($1, 'E2E Phone Customer', '{}', '{+639170000222}', '{}', now()) ON CONFLICT DO NOTHING`, [`e2ephonecust${RUN}`]);
  await sql(`INSERT INTO "JobOrder" (id, number, "customerId", title, "siteAddress", scope, status, "updatedAt") VALUES ($1, $2, $3, 'E2E roof repaint', 'Brgy. San Isidro, Antipolo, Rizal', 'Repaint the roof, two coats.', 'PLANNED', now())`, [`e2ephonejob${RUN}`, `JO-E2E-${RUN}`, `e2ephonecust${RUN}`]);
  await sql(`INSERT INTO "JobAssignment" (id, "jobOrderId", "employeeId", role, "updatedAt") VALUES ($1, $2, $3, 'APPLICATOR', now())`, [`e2ephoneasg${RUN}`, `e2ephonejob${RUN}`, emp.employeeId]);
  return { employeeId: emp.employeeId as string, jobId: `e2ephonejob${RUN}` };
}

test("installable: manifest, icons, service worker, offline page", async ({ page, request }) => {
  const m = await (await request.get("/manifest.webmanifest")).json();
  expect(m).toMatchObject({ short_name: "Pinta", start_url: "/me", display: "standalone", theme_color: "#fd6600" });
  expect(m.icons.some((i: { purpose: string; sizes: string }) => i.purpose === "maskable" && i.sizes === "512x512")).toBe(true);
  for (const i of m.icons) expect((await request.get(i.src)).status()).toBe(200);
  const sw = await request.get("/sw.js");
  expect(sw.headers()["cache-control"]).toContain("no-store");
  expect(await sw.text()).toContain("isPrivate");
  expect((await request.get("/offline")).status()).toBe(200);

  await asApplicator(page);
  await expect.poll(() => page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration())), { timeout: 30_000 }).toBe(true);
  await page.evaluate(() => navigator.serviceWorker.ready);
});

test("home on a phone over 3G: tabs, shortcuts, today's job with directions and the safety check", async ({ page }) => {
  test.setTimeout(360_000);
  await seedJob();
  await asApplicator(page);
  await throttle3g(page);
  const t0 = Date.now();
  await page.goto("/me");
  await page.waitForLoadState("domcontentloaded");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  console.log(`/me over 3G: ${Date.now() - t0} ms to first heading`);
  await page.waitForLoadState("networkidle", { timeout: 120_000 });
  console.log(`/me over 3G: ${Date.now() - t0} ms until interactive (network idle)`);

  const tabs = page.getByRole("navigation", { name: "Employee" });
  for (const name of ["Home", "Attendance", "Jobs", "Leave", "Payslips"]) {
    const link = tabs.getByRole("link", { name });
    await expect(link).toBeVisible();
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  // Nothing wider than the phone
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  const shortcuts = page.getByRole("navigation", { name: "Shortcuts" });
  await expect(shortcuts.getByRole("link", { name: "Requests" })).toBeVisible();

  const job = page.getByText(`JO-E2E-${RUN} · E2E roof repaint`);
  await expect(job).toBeVisible();
  await expect(page.getByRole("link", { name: /Brgy\. San Isidro/ })).toHaveAttribute("href", /google\.com\/maps/);
  const ppe = page.getByRole("group", { name: "Safety gear check" });
  // Over 3G the dev bundle arrives late: wait until React has attached its handlers
  await expect.poll(() => ppe.getByRole("button", { name: "Save check" }).evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps"))), { timeout: 180_000 }).toBe(true);
  console.log(`/me over 3G: ${Date.now() - t0} ms until hydrated`);
  // A tap can land while hydration is still finishing on a loaded dev server: retry until it registers
  await expect(async () => {
    await ppe.getByRole("button", { name: "Save check" }).click();
    await expect(ppe.getByRole("alert")).toHaveText("Tick every item first.", { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  for (const label of ["Hard hat", "Safety goggles", "Respirator or mask", "Gloves", "Safety shoes", "Harness (work at height)"]) await ppe.getByLabel(label).check();
  await ppe.getByRole("button", { name: "Save check" }).click();
  await expect(page.getByText(/Safety check done at/)).toBeVisible({ timeout: 60_000 });
});

test("Filipino: switch the app language and back", async ({ page }) => {
  test.setTimeout(150_000);
  await asApplicator(page);
  await page.goto("/me/profile");
  await page.waitForLoadState("networkidle");
  await page.getByRole("radio", { name: "Filipino" }).click();
  await expect(page.getByRole("navigation", { name: "Empleyado" }).getByRole("link", { name: "Trabaho" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "fil-PH");
  await page.goto("/me/payslips");
  await expect(page.getByRole("heading", { name: "Mga payslip" })).toBeVisible();
  await page.goto("/me/profile");
  await page.getByRole("radio", { name: "English" }).click();
  await expect(page.getByRole("navigation", { name: "Employee" }).getByRole("link", { name: "Jobs" })).toBeVisible();
  expect((await sql(`SELECT locale FROM "User" WHERE email = $1`, [APP.email]))[0].locale).toBe("en");
});

test("payslips: YTD, and private files ask for the password or PIN first", async ({ page }) => {
  test.setTimeout(150_000);
  await sql(`DELETE FROM "RateLimitBucket" WHERE key LIKE 'reauth:%'`);
  await asApplicator(page);
  // Without confirming, the annual summary is refused
  expect((await page.request.get("/api/me/bir-2316?year=2025")).status()).toBe(403);
  await page.goto("/me/payslips");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /BIR 2316\) for 2025/ }).click();
  const dialog = page.getByRole("dialog", { name: "Confirm it's you" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Password or PIN").fill("0001");
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("That password or PIN is wrong.");
  const dl = page.waitForEvent("download");
  await dialog.getByLabel("Password or PIN").fill(APP.password);
  await dialog.getByRole("button", { name: "Confirm" }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toBe("Pinta annual compensation 2025.pdf");
  // The proof lasts a few minutes: a second download needs no prompt
  const again = await page.request.get("/api/me/bir-2316?year=2025");
  expect(again.status()).toBe(200);
  expect((await again.body()).subarray(0, 4).toString()).toBe("%PDF");
  const failed = await sql(`SELECT count(*)::int AS n FROM "AuditLog" WHERE action = 'REAUTH_FAILED' AND at > now() - interval '5 minutes'`);
  expect(failed[0].n).toBeGreaterThan(0);
});

test("requests: COE and cash advance from the phone, decided by HR", async ({ page }) => {
  test.setTimeout(420_000);
  page.on("dialog", (d) => void d.accept("E2E not this cut-off"));
  await sql(`UPDATE "SelfServiceRequest" SET status = 'CANCELLED' WHERE status = 'PENDING' AND "employeeId" = (SELECT "employeeId" FROM "User" WHERE email = $1)`, [APP.email]);
  await asApplicator(page);
  await page.goto("/me/requests");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("What is it for?").fill(`E2E bank loan ${RUN}`);
  await page.getByRole("button", { name: "Request COE" }).click();
  await expect(page.getByText("Request sent to HR. You'll be notified when it's ready.")).toBeVisible();
  await page.getByLabel("Amount (₱)").fill("1500");
  await page.getByLabel("Pay back over (cut-offs)").selectOption("3");
  await page.getByLabel("Reason").fill(`E2E school fees ${RUN}`);
  await page.getByRole("button", { name: "Request cash advance" }).click();
  await expect(page.getByText("Request sent to HR.", { exact: true })).toBeVisible();
  await expect(page.getByText(`E2E bank loan ${RUN}`)).toBeVisible();

  await page.context().clearCookies();
  await signIn(page, E2E_ACCOUNTS.ADMIN.login, E2E_ACCOUNTS.ADMIN.password);
  await expectPath(page, E2E_ACCOUNTS.ADMIN.home);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/admin/hr/requests");
  await page.waitForLoadState("networkidle");
  const coe = page.getByRole("listitem").filter({ hasText: `E2E bank loan ${RUN}` });
  await coe.getByRole("button", { name: /^Approve/ }).click();
  await expect(page.getByText("COE generated and saved to the 201 file.")).toBeVisible({ timeout: 60_000 });
  const cash = page.getByRole("listitem").filter({ hasText: `E2E school fees ${RUN}` });
  await expect(cash).toContainText("₱1,500.00 over 3 cut-off(s)");
  await cash.getByRole("button", { name: /^Approve/ }).click();
  await expect(page.getByText("Approved; the cash advance is on the loan ledger.")).toBeVisible();
  const [loan] = await sql(`SELECT "amountCentavos", "instalmentCentavos" FROM "LoanLedgerEntry" WHERE note LIKE $1`, [`%E2E school fees ${RUN}%`]);
  expect(loan).toEqual({ amountCentavos: 150_000, instalmentCentavos: 50_000 });

  await page.context().clearCookies();
  await page.setViewportSize({ width: 360, height: 740 });
  await asApplicator(page);
  await page.goto("/me/requests");
  const mine = page.getByRole("listitem").filter({ hasText: `E2E bank loan ${RUN}` });
  await expect(mine.getByText("Approved")).toBeVisible();
  const href = await mine.getByRole("link", { name: "Download COE" }).getAttribute("href");
  const pdf = await page.request.get(href!);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  expect(await sql(`SELECT count(*)::int AS n FROM "Notification" n JOIN "User" u ON u.id = n."userId" WHERE u.email = $1 AND n.kind = 'selfservice.decided' AND n."createdAt" > now() - interval '10 minutes'`, [APP.email])).toEqual([{ n: 2 }]);
});

test("offline: banner, cached pages, and a field report saved on the phone then sent", async ({ page, context }) => {
  test.setTimeout(240_000);
  const { jobId } = await seedJob().catch(async () => ({ jobId: `e2ephonejob${RUN}` }));
  await asApplicator(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Visit pages while online so the service worker keeps them
  await page.goto("/me");
  await page.waitForLoadState("networkidle");
  await page.goto(`/me/jobs/${jobId}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: "Submit report" })).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByText("Offline. Your changes are saved on this phone and will be sent later.")).toBeVisible();
  await page.getByLabel("Progress (%)").fill("35");
  await page.getByLabel("m² done, coat 1").fill("42");
  await page.getByLabel("Issues on site").fill(`E2E offline report ${RUN}`);
  await page.getByRole("button", { name: "Submit report" }).click();
  await expect(page.getByText(/1 report saved on this phone, waiting for signal/)).toBeVisible();

  // A cached page still opens with no signal; an unvisited one shows the offline page
  await page.goto("/me").catch(() => undefined);
  await expect(page.getByRole("navigation", { name: "Employee" })).toBeVisible();
  await page.goto("/me/expenses").catch(() => undefined);
  await expect(page.getByRole("heading", { name: /You're offline/ })).toBeVisible();
  // Payslips are never stored on the phone
  const cached = await page.evaluate(async () => {
    const out: string[] = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname);
    return out;
  });
  expect(cached).toContain("/me");
  expect(cached.some((p) => p.startsWith("/me/payslips") || p.startsWith("/api/"))).toBe(false);

  await context.setOffline(false);
  await page.goto(`/me/jobs/${jobId}`);
  await expect(page.getByText("A report saved offline was sent.")).toBeVisible({ timeout: 60_000 });
  await expect.poll(async () => (await sql(`SELECT count(*)::int AS n FROM "JobDailyReport" WHERE "jobOrderId" = $1 AND issues LIKE $2`, [jobId, `%E2E offline report ${RUN}%`]))[0].n).toBe(1);
});

test("phone notifications: the switch reflects what this browser allows", async ({ page }) => {
  test.setTimeout(120_000);
  await asApplicator(page);
  await page.goto("/me/profile");
  await page.waitForLoadState("networkidle");
  const card = page.getByText("Phone notifications", { exact: true }).locator("xpath=ancestor::*[@data-slot='card'][1]");
  // Headless Chromium reports notifications as blocked; a real phone shows "Turn on". Delivery is unit-tested (src/lib/push.test.ts).
  const state = card.getByRole("button", { name: "Turn on" }).or(card.getByText(/blocked in this browser|can't receive notifications/));
  await expect(state).toBeVisible();
  if (await card.getByRole("button", { name: "Turn on" }).isVisible()) {
    await card.getByRole("button", { name: "Turn on" }).click();
    await expect(card.getByText(/Notifications are on|blocked|Couldn't/).first()).toBeVisible();
  }
  await expect(card.getByText("Install Pinta on this phone")).toBeVisible();
});
