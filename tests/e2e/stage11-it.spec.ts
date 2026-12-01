import { expect, type Page, test } from "@playwright/test";
import { config } from "dotenv";
import pg from "pg";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/** Click-through of Stage 11: the IT console (users, roles, integrations, settings, health, audit, devices, privacy). */
test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => isMobile, "Desktop console; phone layout is covered by smoke-nav.");

const IT = E2E_ACCOUNTS.IT_ADMIN;
const RUN = Date.now().toString().slice(-5);
const NAME = `E2E IT User ${RUN}`;
const ROLE = `E2E_ROLE_${RUN}`;

async function as(page: Page, acc: { login: string; password: string; home: string }) {
  await signIn(page, acc.login, acc.password);
  await expectPath(page, acc.home);
}

async function go(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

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

test("users: create, reset password, change to Admin and back, deactivate and reactivate", async ({ page }) => {
  test.setTimeout(180_000);
  page.on("dialog", (d) => void d.accept());
  await as(page, IT);
  await go(page, "/it/users");
  await page.getByLabel("Full name").fill(NAME);
  await page.getByLabel("Email", { exact: true }).fill(`e2e-it-${RUN}@pinta.cppmi.local`);
  await page.locator("select[name=roleKey]").selectOption("APPLICATOR");
  await page.getByRole("button", { name: "Create login" }).click();
  await expect(page.getByLabel("One-time value")).toBeVisible();
  await expect(page.getByLabel("One-time value")).toHaveText(/\S{10,}/);
  await page.getByRole("button", { name: "Done" }).click();

  await go(page, `/it/users?q=e2e-it-${RUN}`);
  await expect(page.getByText(NAME)).toBeVisible();
  await expect(page.getByText("Must change password")).toBeVisible();
  // The username defaults to the email's local part
  await expect(page.getByText(`e2e-it-${RUN}@pinta.cppmi.local · e2e-it-${RUN}`)).toBeVisible();

  await page.getByRole("button", { name: `Reset password for ${NAME}` }).click();
  await expect(page.getByLabel("One-time value")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByRole("button", { name: `Sign out ${NAME} everywhere` }).click();
  await expect(page.getByText(/signed out/i).first()).toBeVisible();

  const role = page.getByRole("combobox", { name: `Role for ${NAME}` });
  await role.selectOption("ADMIN");
  await expect(page.getByText(/now Admin|role changed/i).first()).toBeVisible();
  await expect(role).toHaveValue("ADMIN");
  // Every Admin is told
  await expect.poll(async () => (await sql(`SELECT count(*)::int AS n FROM "Notification" n JOIN "User" u ON u.id = n."userId" WHERE u."roleKey" = 'ADMIN' AND n.title LIKE $1`, [`%${NAME}%`]))[0].n).toBeGreaterThan(0);
  await role.selectOption("APPLICATOR");
  await expect(role).toHaveValue("APPLICATOR");

  await page.getByRole("button", { name: `Deactivate ${NAME}` }).click();
  await expect(page.getByText(NAME)).toBeHidden();
  await go(page, `/it/users?q=e2e-it-${RUN}&show=inactive`);
  await expect(page.getByRole("listitem").filter({ hasText: NAME }).getByText("Deactivated", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: `Reactivate ${NAME}` }).click();
  await expect(page.getByText(NAME)).toBeHidden();

  // A locked account can be unlocked
  await sql(`UPDATE "User" SET "lockedUntil" = now() + interval '1 hour' WHERE email = $1`, [`e2e-it-${RUN}@pinta.cppmi.local`]);
  await go(page, `/it/users?q=e2e-it-${RUN}`);
  const row = page.getByRole("listitem").filter({ hasText: NAME });
  await expect(row.getByText("Locked", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Unlock" }).click();
  await expect(row.getByText("Locked", { exact: true })).toBeHidden();
});

test("roles: clone a role, preview and save a permission change, IT can't grant itself salaries, delete", async ({ page }) => {
  test.setTimeout(180_000);
  page.on("dialog", (d) => void d.accept());
  await as(page, IT);
  await go(page, "/it/roles");
  await expect(page.getByRole("navigation", { name: "Roles" })).toBeVisible();
  await page.getByRole("combobox", { name: "Copy from" }).selectOption("APPLICATOR");
  await page.getByLabel("New role key").fill(ROLE);
  await page.getByLabel("Label", { exact: true }).fill(`E2E Supervisor ${RUN}`);
  await page.getByRole("button", { name: "Clone role" }).click();
  await expect(page).toHaveURL(new RegExp(`role=${ROLE}`));
  const box = page.getByRole("checkbox", { name: /me\.expenses/ });
  await expect(box).toBeChecked();
  await box.uncheck();
  const diff = page.getByLabel("Changes to save");
  await expect(diff.getByText("− me.expenses")).toBeVisible();
  await diff.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/saved|updated/i).first()).toBeVisible();
  await go(page, `/it/roles?role=${ROLE}`);
  await expect(page.getByRole("checkbox", { name: /me\.expenses/ })).not.toBeChecked();

  // The IT role can never be given salary access
  await go(page, "/it/roles?role=IT_ADMIN");
  const sal = page.getByRole("checkbox", { name: /hr\.viewSalary/ });
  if (await sal.isEnabled()) {
    await sal.check();
    await page.getByLabel("Changes to save").getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(/never|can't|cannot/i).first()).toBeVisible();
  }
  const rows = await sql(`SELECT count(*)::int AS n FROM "RolePermission" WHERE "roleKey" = 'IT_ADMIN' AND "permissionKey" IN ('hr.viewSalary','payroll.view')`);
  expect(rows[0].n).toBe(0);

  await go(page, `/it/roles?role=${ROLE}`);
  await page.getByRole("button", { name: "Delete role" }).click();
  await expect(page).toHaveURL(/\/it\/roles$/);
  await expect(page.getByRole("link", { name: `E2E Supervisor ${RUN}` })).toBeHidden();
});

test("integrations: store, mask and clear a secret; connection tests report clearly", async ({ page }) => {
  test.setTimeout(120_000);
  page.on("dialog", (d) => void d.accept());
  await as(page, IT);
  await go(page, "/it/integrations");
  await expect(page.getByText("Credentials", { exact: true })).toBeVisible();
  const input = page.getByLabel("New value for VIBER_BOT_TOKEN");
  await input.fill(`e2e-viber-token-${RUN}-abcdef`);
  await page.getByRole("button", { name: "Save VIBER_BOT_TOKEN" }).click();
  await expect(page.getByText(/stored encrypted · /).first()).toBeVisible();
  await expect(page.getByText(`e2e-viber-token-${RUN}-abcdef`)).toHaveCount(0);
  const stored = await sql(`SELECT value FROM "Setting" WHERE key = 'secret.VIBER_BOT_TOKEN'`);
  expect(JSON.stringify(stored[0].value)).not.toContain("e2e-viber-token");
  await page.getByRole("button", { name: "Clear VIBER_BOT_TOKEN" }).click();
  await expect(page.getByLabel("New value for VIBER_BOT_TOKEN")).toHaveAttribute("placeholder", "Enter value");

  await page.getByRole("button", { name: "Test website connection" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toBeVisible();
});

test("settings, health, devices: change retention, see jobs and errors, revoke a kiosk", async ({ page }) => {
  test.setTimeout(150_000);
  page.on("dialog", (d) => void d.accept());
  await as(page, IT);
  await go(page, "/it/settings");
  await expect(page.getByText("Company profile", { exact: true })).toBeVisible();
  await expect(page.getByText("Asia/Manila", { exact: true })).toBeVisible();
  const ret = page.getByLabel(/Keep audit logs/);
  await ret.selectOption("7");
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  await ret.selectOption("5");

  await go(page, "/it/health");
  await expect(page.getByText(/^OK · \d+ ms$/)).toBeVisible();
  await expect(page.getByText("Timesheet generation (nightly)")).toBeVisible();
  await expect(page.getByText("Server errors", { exact: true })).toBeVisible();

  await sql(`INSERT INTO "KioskDevice" (id, name, "tokenHash", "updatedAt") VALUES ($1, $2, $1, now())`, [`e2ekiosk${RUN}`, `E2E Tablet ${RUN}`]);
  await go(page, "/it/devices");
  await page.getByRole("button", { name: `Revoke E2E Tablet ${RUN}` }).click();
  await expect(page.getByRole("button", { name: `Revoke E2E Tablet ${RUN}` })).toBeHidden();
  const k = await sql(`SELECT "revokedAt" FROM "KioskDevice" WHERE id = $1`, [`e2ekiosk${RUN}`]);
  expect(k[0].revokedAt).not.toBeNull();
});

test("audit log: filters, sensitive reads highlighted, CSV export hides pay figures from IT", async ({ page }) => {
  test.setTimeout(120_000);
  await as(page, IT);
  await go(page, "/it/audit");
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await page.getByRole("combobox", { name: "Action" }).selectOption("LOGIN");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/action=LOGIN/);
  await expect(page.getByRole("cell", { name: "login", exact: true }).first()).toBeVisible();
  const dl = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV" }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^Pinta audit log .*\.csv$/);
  const csv = await (await file.createReadStream()).toArray();
  const text = Buffer.concat(csv).toString("utf8");
  expect(text).toContain("When (Manila),Actor,Action");
  expect(text).toContain("LOGIN");

  // Pay figures are masked for IT
  const r = await page.request.get("/api/it/audit?entity=Employee");
  expect(r.status()).toBe(200);
  expect(await r.text()).not.toMatch(/"basicSalary(Centavos)?":\d/);
});

test("data privacy: employee export goes to HR and the employee only; customer export and anonymize", async ({ page }) => {
  test.setTimeout(180_000);
  page.on("dialog", (d) => void d.accept());
  await sql(`INSERT INTO "Customer" (id, name, emails, phones, tags, "updatedAt") VALUES ($1, $2, '{e2e-privacy@example.com}', '{+639170000111}', '{}', now()) ON CONFLICT DO NOTHING`, [`e2epriv${RUN}`, `E2E Privacy ${RUN}`]);
  await as(page, IT);
  await go(page, "/it/privacy");
  // An employee's copy holds pay records: IT creates it but can't open it
  await page.getByRole("combobox", { name: "Request" }).selectOption("EXPORT");
  await page.getByRole("combobox", { name: "About" }).selectOption("Employee");
  await page.getByLabel("Details").fill(`E2E emailed request ${RUN}`);
  await page.getByRole("button", { name: "Log request" }).click();
  const empRow = page.getByRole("listitem").filter({ hasText: `E2E emailed request ${RUN}` });
  await empRow.getByRole("button", { name: "Create export" }).click();
  await expect(page.getByText(/HR and the employee were notified/).first()).toBeVisible();
  await expect(empRow.getByText(/Export sent to HR and the employee/)).toBeVisible();
  const [req] = await sql(`SELECT "resultUploadId" FROM "DataSubjectRequest" WHERE details = $1`, [`E2E emailed request ${RUN}`]);
  expect((await page.request.get(`/api/files/${req.resultUploadId}?download`)).status()).toBe(404);

  // A customer's copy: IT downloads it
  await page.getByRole("combobox", { name: "About" }).selectOption("Customer");
  await page.getByRole("combobox", { name: "Person" }).selectOption(`e2epriv${RUN}`);
  await page.getByLabel("Details").fill(`E2E customer copy ${RUN}`);
  await page.getByRole("button", { name: "Log request" }).click();
  const custRow = page.getByRole("listitem").filter({ hasText: `E2E customer copy ${RUN}` });
  const popup = page.waitForEvent("popup");
  await custRow.getByRole("button", { name: "Create export" }).click();
  await popup;
  const link = custRow.getByRole("link", { name: "Download export" });
  await expect(link).toBeVisible();
  const zip = await page.request.get((await link.getAttribute("href"))!);
  expect(zip.status()).toBe(200);
  expect((await zip.body()).subarray(0, 2).toString()).toBe("PK");

  await page.getByRole("combobox", { name: "Request" }).selectOption("ANONYMIZE");
  await page.getByRole("combobox", { name: "About" }).selectOption("Customer");
  await page.getByRole("combobox", { name: "Person" }).selectOption(`e2epriv${RUN}`);
  await page.getByLabel("Details").fill(`E2E erase request ${RUN}`);
  await page.getByRole("button", { name: "Log request" }).click();
  await page.getByRole("listitem").filter({ hasText: `E2E erase request ${RUN}` }).getByRole("button", { name: "Anonymize" }).click();
  await expect.poll(async () => (await sql(`SELECT name FROM "Customer" WHERE id = $1`, [`e2epriv${RUN}`]))[0].name).not.toContain("E2E Privacy");
  const logged = await sql(`SELECT count(*)::int AS n FROM "AuditLog" WHERE entity = 'DataSubjectRequest' AND at > now() - interval '10 minutes'`);
  expect(logged[0].n).toBeGreaterThan(2);

  // HR can open the employee's copy
  await page.context().clearCookies();
  await as(page, E2E_ACCOUNTS.ADMIN);
  const hr = await page.request.get(`/api/files/${req.resultUploadId}?download`);
  expect(hr.status()).toBe(200);
  expect((await hr.body()).subarray(0, 2).toString()).toBe("PK");
});

test("IT never sees salaries or 201 contents; other roles can't open the IT console", async ({ page }) => {
  test.setTimeout(120_000);
  await as(page, IT);
  expect((await page.request.get("/api/payroll/runs/x/register")).status()).toBe(403);
  // IT may list employees (no salary), as the permission matrix allows
  const list = await page.request.get("/api/hr/employees/export?format=csv");
  expect(list.status()).toBe(200);
  expect(await list.text()).not.toMatch(/Rate \(PHP\)|Pay basis/);
  await go(page, "/admin/payroll");
  await expect(page.getByText(/not allowed|don.t have access|forbidden/i).first()).toBeVisible();
  await page.context().clearCookies();
  await as(page, E2E_ACCOUNTS.APPLICATOR);
  const r = await page.request.get("/api/it/audit");
  expect(r.status()).toBe(403);
  await go(page, "/it/users");
  await expect(page.getByText(/not allowed|don.t have access|forbidden/i).first()).toBeVisible();
});
