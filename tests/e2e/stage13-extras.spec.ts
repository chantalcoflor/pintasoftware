import { expect, type Page, test } from "@playwright/test";
import { config } from "dotenv";
import pg from "pg";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/** Click-through of Stage 13: reports, automations, recruitment, performance, training and safety, assets, customer portal, assistant. */
test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => isMobile, "Desktop pages; the phone app is covered by stage 12.");

const { ADMIN, ENGINEERING: ENG, IT_ADMIN: IT, APPLICATOR: APP } = E2E_ACCOUNTS;
const RUN = Date.now().toString().slice(-5);
const REPORTS = ["headcount", "turnover", "tenure", "probation", "attendance", "leave-usage", "payroll-cost", "job-costs", "overtime", "contributions", "leads-by-source", "funnel", "response-time", "quotations", "revenue-mix", "top-customers", "agents", "job-margin", "sqm-per-crew", "materials-variance", "production-output", "stock-value"];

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

async function as(page: Page, acc: { login: string; password: string; home: string }) {
  await page.context().clearCookies();
  await signIn(page, acc.login, acc.password);
  await expectPath(page, acc.home);
}

async function go(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

async function seedJob(status = "PLANNED") {
  const [emp] = await sql(`SELECT "employeeId" FROM "User" WHERE email = $1`, [APP.email]);
  await sql(`INSERT INTO "Customer" (id, name, emails, phones, tags, "updatedAt") VALUES ($1, 'E2E Portal Customer', '{e2e-portal@example.com}', '{}', '{}', now()) ON CONFLICT DO NOTHING`, [`e2ec13${RUN}`]);
  await sql(`INSERT INTO "JobOrder" (id, number, "customerId", title, "siteAddress", scope, status, "progressPct", "updatedAt") VALUES ($1, $2, $3, 'E2E warehouse roof', 'Calamba, Laguna', 'Two coats.', $4, 40, now()) ON CONFLICT DO NOTHING`, [`e2ej13${RUN}`, `JO-E2E13-${RUN}`, `e2ec13${RUN}`, status]);
  return { jobId: `e2ej13${RUN}`, employeeId: emp.employeeId as string };
}

test("reports: every report opens for Admin, exports to Excel, weekly e-mail toggles; Engineering sees only its reports", async ({ page }) => {
  test.setTimeout(600_000);
  await as(page, ADMIN);
  await go(page, "/reports");
  for (const g of ["HR", "Payroll", "Sales and CRM", "Operations"]) await expect(page.getByRole("main").getByText(g, { exact: true })).toBeVisible();
  for (const key of REPORTS) {
    const r = await page.goto(`/reports/${key}?from=2026-01-01&to=2026-12-31`);
    expect(r?.status(), key).toBe(200);
    await expect(page.getByRole("form", { name: "Report filters" })).toBeVisible();
    await expect(page.getByText("This page couldn't load|Application error", { exact: false })).toHaveCount(0);
  }
  await go(page, "/reports/headcount");
  await expect(page.getByRole("cell", { name: "Total" }).or(page.getByRole("columnheader", { name: "Total" }))).toBeVisible();
  const dl = page.waitForEvent("download");
  await page.getByRole("link", { name: "Excel" }).click();
  expect((await dl).suggestedFilename()).toMatch(/^Pinta Headcount .*\.xlsx$/);
  await page.getByRole("button", { name: "E-mail me weekly" }).click();
  await expect(page.getByRole("button", { name: "Stop weekly e-mail" })).toBeVisible();
  await page.getByRole("button", { name: "Stop weekly e-mail" }).click();
  await expect(page.getByRole("button", { name: "E-mail me weekly" })).toBeVisible();

  await as(page, ENG);
  await go(page, "/reports");
  await expect(page.getByRole("main").getByText("Operations", { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText("Payroll", { exact: true })).toHaveCount(0);
  expect((await page.goto("/reports/payroll-cost"))?.status()).toBe(404);
  expect((await page.request.get("/api/reports/headcount")).status()).toBe(404);
});

test("automations: defaults listed; build a rule; daily scan and a due follow-up run", async ({ page }) => {
  test.setTimeout(240_000);
  page.on("dialog", (d) => void d.accept());
  await as(page, ADMIN);
  await go(page, "/automations");
  for (const n of ["Follow up a quotation 3 days after sending", "Remind the customer the day before a site inspection", "Ask the customer how we did 7 days after a job is done", "Offer a re-coating 60 days before a warranty ends", "Alert HR 30 days before a 201 document expires"]) await expect(page.getByText(n, { exact: false }).first()).toBeVisible();

  // Build: when stock is below reorder → notify Admin
  const form = page.getByRole("form", { name: "New automation" });
  await form.getByLabel("Rule name").fill(`E2E low stock alert ${RUN}`);
  await form.getByLabel("When").selectOption("stock.low");
  await form.getByRole("button", { name: "Condition" }).click();
  await form.getByLabel("Condition 1 field").selectOption("itemType");
  await form.getByLabel("Condition 1 value").selectOption("RAW");
  await form.getByLabel("Action 1 to").selectOption("role:ADMIN");
  await form.getByLabel("Title").fill("E2E low: {{item}} ({{onHand}} left)");
  await form.getByRole("button", { name: "Create rule" }).click();
  await expect(page.getByText("Rule created.")).toBeVisible();
  await expect(page.getByText(`E2E low stock alert ${RUN}`)).toBeVisible();

  await sql(`INSERT INTO "StockItem" (id, "itemType", sku, name, unit, "qtyOnHand", "reorderPoint", "unitCostCentavos", "updatedAt") VALUES ($1, 'RAW', $2, 'E2E Resin low', 'kg', 1, 10, 1000, now())`, [`e2es13${RUN}`, `E2E-LOW-${RUN}`]);
  // A quotation sent 4 days ago with no reply, and its follow-up run now due
  await sql(`INSERT INTO "Customer" (id, name, emails, phones, tags, "updatedAt") VALUES ($1, 'E2E Followup Customer', '{}', '{}', '{}', now())`, [`e2eqc${RUN}`]);
  await sql(`INSERT INTO "Quotation" (id, number, "baseNumber", revision, "customerId", status, "issueDate", "validUntil", "vatMode", "vatRateBps", "subtotalCentavos", "discountCentavos", "vatCentavos", "totalCentavos", "sentAt", "updatedAt") VALUES ($1, $2, $2, 0, $3, 'SENT', now(), now() + interval '30 days', 'INCLUSIVE', 1200, 100000, 0, 10714, 100000, now() - interval '4 days', now())`, [`e2eq${RUN}`, `QTN-E2E-${RUN}`, `e2eqc${RUN}`]);
  const [rule] = await sql(`SELECT id FROM "AutomationRule" WHERE key = 'quotation-follow-up'`);
  await sql(`INSERT INTO "AutomationRun" (id, "ruleId", event, "subjectType", "subjectId", "dedupeKey", payload, "dueAt", "updatedAt") VALUES ($1, $2, 'quotation.sent', 'Quotation', $3, $4, '{}', now() - interval '1 minute', now())`, [`e2er${RUN}`, rule.id, `e2eq${RUN}`, `quotation.sent:e2eq${RUN}`]);

  await page.getByRole("button", { name: "Check now" }).click();
  await expect(page.getByText(/Checked: \d+ new firing/)).toBeVisible({ timeout: 60_000 });
  await expect.poll(async () => (await sql(`SELECT count(*)::int AS n FROM "Notification" WHERE title = $1`, ["E2E low: E2E Resin low (1 left)"]))[0].n).toBeGreaterThan(0);
  await expect.poll(async () => (await sql(`SELECT status FROM "AutomationRun" WHERE id = $1`, [`e2er${RUN}`]))[0].status).toBe("DONE");
  const [task] = await sql(`SELECT title FROM "Activity" WHERE "entityId" = $1 AND type = 'TASK'`, [`e2eq${RUN}`]);
  expect(task.title).toBe(`Follow up quotation QTN-E2E-${RUN} with E2E Followup Customer`);
  await go(page, "/automations");
  await expect(page.getByText(/notified 1|notified \d+/).first()).toBeVisible();

  // Turn the new rule off, then delete it
  await page.getByRole("checkbox", { name: `E2E low stock alert ${RUN} on` }).uncheck();
  await expect(page.getByText("Rule turned off.")).toBeVisible();
  await page.getByRole("button", { name: `Delete E2E low stock alert ${RUN}` }).click();
  await expect(page.getByText(`E2E low stock alert ${RUN}`)).toHaveCount(0);

  // Engineering may edit automations; the applicator may not
  await as(page, APP);
  await go(page, "/automations");
  await expect(page).toHaveURL(/\/me/);
});

test("recruitment: post an opening, apply from the public careers page, move through the pipeline, convert", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await as(page, ADMIN);
  await go(page, "/admin/hr/recruitment");
  await page.getByLabel("Position title").fill(`E2E Field Applicator ${RUN}`);
  await page.getByLabel(/Description and requirements/).fill("Painting experience preferred.");
  await page.getByRole("button", { name: "Post opening" }).click();
  await expect(page.getByText("Opening posted.")).toBeVisible();

  const pub = await browser.newContext();
  const p = await pub.newPage();
  await p.goto("/careers");
  const sec = p.getByRole("region", { name: `E2E Field Applicator ${RUN}` });
  await sec.getByLabel("Full name").fill(`Juan E2E ${RUN}`);
  await sec.getByLabel("Mobile").fill("0917 555 0101");
  await sec.getByRole("button", { name: "Send application" }).click();
  // The browser blocks it until the privacy consent is ticked (the server checks again)
  expect(await sec.getByLabel(/I agree/).evaluate((el) => (el as HTMLInputElement).validity.valueMissing)).toBe(true);
  await sec.getByLabel(/I agree/).check();
  await sec.getByRole("button", { name: "Send application" }).click();
  await expect(sec.getByRole("status")).toContainText("We received your application");
  await pub.close();

  await page.getByRole("link", { name: new RegExp(`E2E Field Applicator ${RUN}`) }).click();
  await page.waitForLoadState("networkidle");
  const applied = page.getByRole("region", { name: "Applied" });
  await expect(applied.getByText(`Juan E2E ${RUN}`)).toBeVisible();
  await page.getByLabel(`Stage for Juan E2E ${RUN}`).selectOption("OFFER");
  await expect(page.getByRole("region", { name: "Offer" }).getByText(`Juan E2E ${RUN}`)).toBeVisible();
  const offer = page.getByRole("region", { name: "Offer" });
  await offer.getByText("Interview and notes").click();
  await offer.getByLabel(`Interview time for Juan E2E ${RUN}`).fill("2026-12-10T10:00");
  await offer.getByRole("button", { name: "Schedule interview" }).click();
  await expect(page.getByText("Interview added to the calendar.")).toBeVisible();
  expect((await sql(`SELECT count(*)::int AS n FROM "CalendarEvent" WHERE "sourceType" = 'Applicant' AND title LIKE $1`, [`%Juan E2E ${RUN}%`]))[0].n).toBe(1);
  await offer.getByRole("link", { name: "Convert to employee" }).click();
  await expect(page.getByRole("heading", { name: "Add employee" })).toBeVisible();
  await expect(page.getByText(/Filled in from Juan E2E/)).toBeVisible();
  await expect(page.getByLabel("Last name")).toHaveValue(`E2E ${RUN}`);
  await expect(page.getByLabel("First name")).toHaveValue("Juan");
});

test("performance: a review cycle with the employee's self-review and HR's KPI review", async ({ page }) => {
  test.setTimeout(240_000);
  page.on("dialog", (d) => void d.accept());
  await as(page, ADMIN);
  await go(page, "/admin/hr/performance");
  await page.getByLabel("Cycle name").fill(`E2E ${RUN} annual`);
  await page.getByRole("button", { name: "Start review cycle" }).click();
  await expect(page.getByText(/review\(s\) opened/)).toBeVisible();

  await as(page, APP);
  await go(page, "/me/review");
  await page.getByLabel(/Your self-review/).fill("E2E: finished every roof on schedule; want to learn spray equipment.");
  await page.getByRole("button", { name: "Save self-review" }).click();
  await expect(page.getByText("Self-review saved. HR will see it.")).toBeVisible();

  await as(page, ADMIN);
  await go(page, `/admin/hr/performance?cycle=${encodeURIComponent(`E2E ${RUN} annual`)}`);
  await page.getByRole("link", { name: /Suganob, Romeo/ }).click();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(/finished every roof on schedule/)).toBeVisible();
  await page.getByLabel("Manager's review").fill("E2E solid year.");
  await page.getByLabel(/Overall rating/).selectOption("4");
  await page.getByRole("button", { name: "Complete review" }).click();
  await expect(page.getByText("Review completed.")).toBeVisible();
  const [r] = await sql(`SELECT rating, "completedAt" FROM "PerformanceReview" WHERE cycle = $1 AND "employeeId" = (SELECT "employeeId" FROM "User" WHERE email = $2)`, [`E2E ${RUN} annual`, APP.email]);
  expect(r.rating).toBe(4);
  expect(r.completedAt).not.toBeNull();
});

test("training and safety: certificates gate crew assignment; field incident report reaches HR", async ({ page }) => {
  test.setTimeout(240_000);
  const { jobId } = await seedJob();
  await as(page, ENG);
  await go(page, `/engineering/jobs/${jobId}`);
  await page.getByRole("checkbox", { name: "Working at heights" }).check();
  await page.getByRole("button", { name: "Save required certificates" }).click();
  await expect(page.getByText(/Required certificates saved/)).toBeVisible();
  await page.getByRole("checkbox", { name: /Suganob, Romeo/ }).check();
  await page.getByRole("button", { name: "Save crew" }).click();
  await expect(page.getByText(/lacks Working at heights/)).toBeVisible();

  await as(page, ADMIN);
  await go(page, "/admin/hr/training");
  await page.getByLabel("Employee").selectOption({ label: "Suganob, Romeo" });
  await page.locator("select[name=certification]").selectOption("WORKING_AT_HEIGHTS");
  await page.getByLabel("Training title and provider").fill(`E2E heights course ${RUN}`);
  await page.getByLabel("Issued on").fill("2026-01-15");
  await page.getByLabel(/Expires on/).fill("2028-01-15");
  await page.getByRole("button", { name: "Record certificate" }).click();
  await expect(page.getByText("Certificate recorded.")).toBeVisible();

  await as(page, ENG);
  await go(page, `/engineering/jobs/${jobId}`);
  await page.getByRole("checkbox", { name: /Suganob, Romeo/ }).check();
  await page.getByRole("button", { name: "Save crew" }).click();
  await expect(page.getByText(/Crew saved/)).toBeVisible();

  await as(page, APP);
  await go(page, "/me/incidents");
  await page.getByLabel("What happened?").selectOption("NEAR_MISS");
  await page.getByLabel(/Job \(optional\)/).selectOption({ label: `JO-E2E13-${RUN} · E2E warehouse roof` });
  await page.getByLabel("Describe it").fill(`E2E ladder slipped on wet roof ${RUN}, no one hurt.`);
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText(/Report sent/)).toBeVisible();

  await as(page, ADMIN);
  await go(page, "/admin/hr/safety");
  await expect(page.getByText(`E2E ladder slipped on wet roof ${RUN}, no one hurt.`)).toBeVisible();
});

test("assets: add, issue and return PPE", async ({ page }) => {
  test.setTimeout(150_000);
  await as(page, ADMIN);
  await go(page, "/admin/hr/assets");
  await page.getByLabel("Tag").fill(`E2E-PPE-${RUN}`);
  await page.getByLabel("Name").fill("E2E Safety harness");
  await page.getByLabel("Category").selectOption("PPE");
  await page.getByRole("button", { name: "Add asset" }).click();
  await expect(page.getByText("Asset added.")).toBeVisible();
  const label = `E2E Safety harness (E2E-PPE-${RUN})`;
  await page.getByLabel(`Issue ${label} to`).selectOption({ label: "Suganob, Romeo" });
  await page.getByRole("listitem").filter({ hasText: label }).getByRole("button", { name: "Issue" }).click();
  await expect(page.getByText(/with Romeo Suganob since/)).toBeVisible();
  page.once("dialog", (d) => void d.accept("Good"));
  await page.getByRole("button", { name: `Record return of ${label}` }).click();
  await expect(page.getByRole("listitem").filter({ hasText: label }).getByText("in stock", { exact: false })).toBeVisible();
});

test("customer portal: link from the job page, progress view, sign-off once done", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const { jobId } = await seedJob();
  await as(page, ENG);
  await go(page, `/engineering/jobs/${jobId}`);
  await page.getByRole("button", { name: "Create customer link" }).click();
  const url = (await page.getByLabel("Customer link").textContent())!.trim();
  expect(url).toMatch(/\/portal\/job\/[A-Za-z0-9_-]{20,}$/);
  const path = new URL(url).pathname;

  const pub = await browser.newContext();
  const c = await pub.newPage();
  await c.goto(path);
  await expect(c.getByRole("heading", { name: "E2E warehouse roof" })).toBeVisible();
  await expect(c.getByText("40%")).toBeVisible();
  await expect(c.getByText(/once the crew finishes/)).toBeVisible();
  await sql(`UPDATE "JobOrder" SET status = 'DONE', "progressPct" = 100, "completedAt" = now() WHERE id = $1`, [jobId]);
  await c.reload();
  await c.getByLabel("Your full name").fill(`Ana E2E ${RUN}`);
  await c.getByRole("button", { name: "Sign off" }).click();
  await expect(c.getByText("Tick the box to confirm.")).toBeVisible();
  await c.getByLabel(/I confirm the work is finished/).check();
  await c.getByRole("button", { name: "Sign off" }).click();
  await expect(c.getByText(`Signed off by Ana E2E ${RUN}`)).toBeVisible();
  expect((await pub.request.get("/portal/job/not-a-real-token-at-all-xxxxx")).status()).toBe(200);
  await c.goto("/portal/job/not-a-real-token-at-all-xxxxx");
  await expect(c.getByText("This link isn't valid")).toBeVisible();
  await pub.close();

  await go(page, `/engineering/jobs/${jobId}`);
  await expect(page.getByText(`Signed off by Ana E2E ${RUN}`)).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Turn off link" }).click();
  await expect(page.getByText("The customer link no longer works.")).toBeVisible();
});

test("assistant: off by default, IT turns it on, answers only what each role may see, every prompt logged", async ({ page }) => {
  test.setTimeout(240_000);
  await as(page, ADMIN);
  await expect(page.getByRole("button", { name: "Ask Pinta" })).toHaveCount(0);
  await as(page, IT);
  await go(page, "/it/settings");
  await page.getByLabel("Pinta assistant").selectOption("true");
  await expect(page.getByText("Saved.")).toBeVisible();

  await as(page, ADMIN);
  await go(page, "/admin");
  await page.getByRole("button", { name: "Ask Pinta" }).click();
  await page.getByLabel("Your question").fill("How many leaves are pending?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Ask Pinta" }).getByText(/leave requests? waiting|No leave requests are waiting/)).toBeVisible();
  await page.getByLabel("Your question").fill("What's my salary history?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText(/answered only from these built-in questions/)).toBeVisible();

  await as(page, IT);
  await go(page, "/it");
  await page.getByRole("button", { name: "Ask Pinta" }).click();
  await page.getByLabel("Your question").fill("How many leaves are pending?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText(/I can answer questions like/)).toBeVisible();
  await expect(page.getByText(/leave requests? waiting/)).toHaveCount(0);
  await go(page, "/it/settings");
  await expect(page.getByText("What's my salary history?")).toBeVisible();
  await page.getByLabel("Pinta assistant").selectOption("false");
  await expect(page.getByText("Saved.").first()).toBeVisible();
});
