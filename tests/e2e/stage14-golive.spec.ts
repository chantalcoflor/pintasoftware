import { createHmac, randomUUID } from "node:crypto";

import { expect, type Browser, type Page, test } from "@playwright/test";
import { config } from "dotenv";
import pg from "pg";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/**
 * Stage 14 go-live happy paths, one per role, end to end through the real screens:
 *  ADMIN: hire a probationary employee → they sign in → file leave → Admin approves on the
 *         dashboard → leave on the team calendar → Admin runs payroll → they download the payslip.
 *  ENGINEERING: signed website webhook → lead and inspection → note in the inbox → quotation →
 *         job order → the crew sees the job on the phone.
 *  IT: deactivate a user → that user is signed out at once.
 */
test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => isMobile, "Desktop journeys; the phone app is covered by stage 12.");
config({ path: [".env.local", ".env"], quiet: true });

const { ADMIN, ENGINEERING: ENG, IT_ADMIN: IT, APPLICATOR: APP } = E2E_ACCOUNTS;
const RUN = Date.now().toString().slice(-6);
const LAST = `E2Elive${RUN}`;
const NEW_PASSWORD = `E2E-Live-${RUN}-Ok!`;

async function sql(text: string, values: unknown[] = []) {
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
async function fresh(browser: Browser) {
  const ctx = await browser.newContext();
  return { ctx, page: await ctx.newPage() };
}
function nextMonday(extra = 0) {
  const now = new Date(Date.now() + 8 * 3600_000);
  const add = ((8 - now.getUTCDay()) % 7 || 7) + extra;
  return new Date(now.getTime() + add * 86_400_000).toISOString().slice(0, 10);
}

test("ADMIN: hire → first sign-in → leave → approve on the dashboard → calendar → payroll → payslip", async ({ page, browser }) => {
  test.setTimeout(900_000);
  page.on("dialog", (d) => void d.accept()); // payroll approve / mark paid confirmations
  // 1. Hire a probationary applicator with a login
  await as(page, ADMIN);
  await page.goto("/admin/hr/employees/new");
  await page.getByLabel("Last name").fill(LAST);
  await page.getByLabel("First name").fill("Rosa");
  await page.getByLabel("Mobile").fill("0917 765 4321");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("Department").selectOption({ label: "Operations" });
  await page.getByLabel("Position").selectOption({ label: "Applicator" });
  await page.getByText("Field crew (works at client sites)").click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel(/Rate per hour/).fill("82");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const email = `e2elive-${RUN}@pinta.cppmi.local`;
  await page.getByLabel("Login email").fill(email);
  await page.getByRole("button", { name: "Add employee" }).click();
  await expect(page.getByText(/is in Pinta/)).toBeVisible({ timeout: 60_000 });
  const temp = (await page.getByText("Temporary password (shown once, also emailed)").locator("xpath=following-sibling::div[1]").innerText()).trim();
  expect(temp.length).toBeGreaterThan(8);
  const [emp] = await sql(`SELECT e.id, e.status, p."hourlyRateCentavos" FROM "Employee" e JOIN "PayProfile" p ON p."employeeId" = e.id WHERE e."lastName" = $1`, [LAST]);
  expect(emp).toMatchObject({ status: "PROBATIONARY", hourlyRateCentavos: 8200 });

  // 2. The new employee signs in and must choose a password
  const me = await fresh(browser);
  await signIn(me.page, email, temp);
  await expectPath(me.page, "/change-password");
  await me.page.getByLabel("Current password").fill(temp);
  await me.page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await me.page.getByLabel("Repeat new password").fill(NEW_PASSWORD);
  await me.page.getByRole("button", { name: /Change password|Save/ }).click();
  await expectPath(me.page, "/me");

  // 3. Files leave
  await me.page.goto("/me/leave/new");
  await me.page.waitForLoadState("networkidle");
  await me.page.getByLabel("Leave type").selectOption({ label: "Leave without pay" });
  await me.page.getByLabel("First day").fill(nextMonday(14));
  await me.page.getByLabel("Last day").fill(nextMonday(15));
  await me.page.getByLabel("Reason").fill(`E2E go-live family event ${RUN}`);
  await me.page.getByRole("button", { name: "File leave" }).click();
  await expectPath(me.page, "/me/leave");

  // 4. Admin approves it from the dashboard
  await page.goto("/admin");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: new RegExp(`^Approve .*${LAST}`) }).click();
  await expect(page.getByText(/approved/i).first()).toBeVisible();
  await expect.poll(async () => (await sql(`SELECT status FROM "LeaveRequest" WHERE reason = $1`, [`E2E go-live family event ${RUN}`]))[0]?.status).toBe("APPROVED");

  // 5. It's on the team calendar
  await page.goto("/admin/leave");
  await page.getByRole("navigation", { name: "Leave sections" }).getByRole("link", { name: "Team calendar", exact: true }).click();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(new RegExp(LAST)).first()).toBeVisible();

  // 6. Admin runs payroll for the next cut-off with the new hire's hours. A B cut-off needs its
  //    A cut-off computed first (SSS uses the month's gross), so compute A if no run has yet.
  await page.goto("/admin/payroll");
  const nextCode = await page.getByLabel("Cut-off").locator("option").first().getAttribute("value");
  if (nextCode!.endsWith("-B")) {
    const aCode = nextCode!.replace(/-B$/, "-A");
    const [aRun] = await sql(`SELECT r.id FROM "PayrollRun" r JOIN "PayrollPeriod" p ON p.id = r."periodId" WHERE p.code = $1 AND r."isCurrent" AND r.status <> 'DRAFT'`, [aCode]);
    if (!aRun) {
      await page.getByLabel("Cut-off").selectOption(aCode);
      await page.getByRole("button", { name: "Start run" }).click();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 90_000 }).toMatch(/\/admin\/payroll\/runs\/c/);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Compute", exact: true }).click();
      await expect(page.getByText(/Computed \d+ payslip/)).toBeVisible({ timeout: 120_000 });
      await page.goto("/admin/payroll");
    }
  }
  await page.getByLabel("Cut-off").selectOption(nextCode!);
  await page.getByLabel("Method").selectOption("COMPLIANT");
  await page.getByRole("button", { name: "Start run" }).click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 90_000 }).toMatch(/\/admin\/payroll\/runs\/c/);
  await page.waitForLoadState("networkidle");
  await page.getByLabel(`Total working hours for ${LAST}, Rosa`).fill("80");
  await page.getByRole("button", { name: /Save changes \(1\)/ }).click();
  await expect(page.getByText(/Saved 1 row/)).toBeVisible();
  await page.getByRole("button", { name: "Compute", exact: true }).click();
  await expect(page.getByText(/Computed \d+ payslip/)).toBeVisible({ timeout: 120_000 });
  await expect(async () => {
    await page.getByRole("button", { name: "Approve" }).click({ timeout: 5_000 });
    await expect(page.getByText("Run approved.")).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 120_000 });
  await page.getByRole("button", { name: "Mark paid" }).click();
  await expect(page.getByText(/Marked paid/)).toBeVisible({ timeout: 120_000 });
  const [slip] = await sql(`SELECT s."basicCentavos", s."holidayPayCentavos", s."grossCentavos", s."releasedAt" FROM "Payslip" s JOIN "Employee" e ON e.id = s."employeeId" JOIN "PayrollRun" r ON r.id = s."runId" JOIN "PayrollPeriod" p ON p.id = r."periodId" WHERE e."lastName" = $1 AND p.code = $2 AND r."isCurrent"`, [LAST, nextCode]);
  // 80 hours at ₱82; a cut-off with an unworked regular holiday (e.g. Christmas) adds 8 paid hours
  expect(slip.basicCentavos).toBe(80 * 8200);
  expect(slip.grossCentavos).toBe(slip.basicCentavos + slip.holidayPayCentavos);
  expect(slip.releasedAt).not.toBeNull();

  // 7. The employee downloads the payslip (password re-check first)
  await me.page.goto("/me/payslips");
  await me.page.waitForLoadState("networkidle");
  await me.page.getByRole("button", { name: /Download payslip/ }).first().click();
  const dialog = me.page.getByRole("dialog", { name: "Confirm it's you" });
  await dialog.getByLabel("Password or PIN").fill(NEW_PASSWORD);
  const dl = me.page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Confirm" }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.pdf$/);
  await me.ctx.close();
});

test("ENGINEERING: signed website webhook → lead → inbox note → quotation → job order → crew sees it on the phone", async ({ page, request, browser }) => {
  test.setTimeout(600_000);
  const secret = process.env.WEBSITE_WEBHOOK_SECRET ?? "";
  test.skip(!secret, "WEBSITE_WEBHOOK_SECRET isn't set in .env.local");
  const ref = `INS-LIVE-${RUN}`;
  const now = new Date().toISOString();
  const body = JSON.stringify({
    id: randomUUID(),
    event: "lead.inspection_requested",
    apiVersion: "2026-11-27",
    occurredAt: now,
    data: { lead: { id: `lead-live-${RUN}`, reference: ref, type: "SITE_INSPECTION", status: "NEW", createdAt: now, updatedAt: now, contact: { name: `E2E Live Customer ${RUN}`, company: null, email: `e2e-live-${RUN}@example.com`, phone: "0917 555 0199" }, message: "Warehouse roof needs waterproofing", inspection: { projectAddress: "Naic, Cavite", projectType: "Roof waterproofing", approxAreaSqm: 300, preferredDate: nextMonday(3) }, quoteItems: [], dealerApplication: null, uploads: [] } },
  });
  const t = Math.floor(Date.now() / 1000);
  const sig = `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
  const res = await request.post("/api/integrations/website/webhook", { data: body, headers: { "Content-Type": "application/json", "X-CPPMI-Signature": sig, "X-CPPMI-Delivery": randomUUID() } });
  expect(res.status()).toBe(200);
  await expect.poll(async () => (await sql(`SELECT count(*)::int AS n FROM "Lead" WHERE reference = $1`, [ref]))[0].n, { timeout: 60_000 }).toBe(1);

  await as(page, ENG);
  await page.goto("/engineering/inbox");
  await page.getByRole("link", { name: new RegExp(`E2E Live Customer ${RUN}`) }).first().click();
  await page.waitForLoadState("networkidle");
  await page.getByRole("textbox", { name: /^(Internal note|Reply)$/ }).fill("E2E go-live: called, inspection confirmed");
  await page.getByRole("button", { name: /^(Add note|Send)$/ }).click();
  await expect(page.getByRole("list", { name: "Messages" }).getByText("E2E go-live: called, inspection confirmed")).toBeVisible();

  const [insp] = await sql(`SELECT i.id FROM "SiteInspection" i JOIN "Lead" l ON l.id = i."leadId" WHERE l.reference = $1`, [ref]);
  await page.goto(`/engineering/inspections/${insp.id}`);
  await page.getByRole("link", { name: "Create quotation" }).click();
  await expect(page.getByRole("heading", { name: "New quotation" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Application per m²" }).click();
  await page.getByLabel(/^Unit price, line \d+$/).last().fill("180");
  await page.getByRole("button", { name: "Save quotation" }).click();
  await expect(page).toHaveURL(/\/engineering\/quotations\/c/, { timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  const quotationUrl = page.url();
  await page.getByRole("button", { name: "Mark sent" }).click();
  // With a customer conversation, Pinta opens it with the quotation PDF ready to send
  await expect(page.getByRole("list", { name: "Messages" }).getByText(/Quotation QTN-.* ready to send/)).toBeVisible({ timeout: 60_000 });
  await page.goto(quotationUrl);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Accepted" }).click();
  await expect(page.getByText("Accepted; the lead is won.")).toBeVisible();
  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Create job order" }).click();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Create job order" }).click();
  await expect(page).toHaveURL(/\/engineering\/jobs\/c/, { timeout: 60_000 });
  const jobNo = (await page.getByRole("heading", { level: 1 }).innerText()).match(/JO-[\w-]+/)![0];
  await page.waitForLoadState("networkidle");
  await page.getByRole("checkbox", { name: /Suganob, Romeo/ }).check();
  await page.getByRole("button", { name: "Save crew" }).click();
  await expect(page.getByText(/Crew saved/)).toBeVisible();

  // The applicator sees it on the phone
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true });
  const p = await phone.newPage();
  await signIn(p, APP.login, APP.password);
  await expectPath(p, "/me");
  await p.goto("/me/jobs");
  await expect(p.getByText(jobNo).first()).toBeVisible();
  await phone.close();
});

test("IT: deactivating a user signs them out at once", async ({ page, browser }) => {
  test.setTimeout(240_000);
  page.on("dialog", (d) => void d.accept());
  await as(page, IT);
  await page.goto("/it/users");
  const name = `E2E Live IT ${RUN}`;
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(`e2e-it-live-${RUN}@pinta.cppmi.local`);
  await page.locator("select[name=roleKey]").selectOption("APPLICATOR");
  await page.getByRole("button", { name: "Create login" }).click();
  const temp = (await page.getByLabel("One-time value").innerText()).trim();

  const them = await fresh(browser);
  await signIn(them.page, `e2e-it-live-${RUN}@pinta.cppmi.local`, temp);
  await expectPath(them.page, "/change-password");

  await page.goto(`/it/users?q=e2e-it-live-${RUN}`);
  await page.getByRole("button", { name: `Deactivate ${name}` }).click();
  await expect(page.getByText(name)).toBeHidden();
  await them.page.goto("/me");
  await expectPath(them.page, "/login");
  await them.ctx.close();
});
