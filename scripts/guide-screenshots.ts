/**
 * Screenshots for docs/pinta/guides (Stage 14). Run against a Pinta that uses the DEMO
 * database only (never real data):
 *
 *   DATABASE_URL=<demo db> npx next dev -p 3002        (another terminal)
 *   GUIDE_BASE_URL=http://localhost:3002 npx tsx scripts/guide-screenshots.ts
 *
 * Logins are the development accounts linked to fictional demo people.
 */
import { chromium, type Page } from "@playwright/test";

const BASE = process.env.GUIDE_BASE_URL ?? "http://localhost:3002";
const OUT = "docs/pinta/guides/img";
const LOGINS = {
  admin: { login: "admin", password: "Pinta-Admin-2026!" },
  engineering: { login: "engineering@pinta.cppmi.local", password: "Pinta-Eng-2026!" },
  it: { login: "itadmin", password: "Pinta-IT-2026!" },
  applicator: { login: "applicator@pinta.cppmi.local", password: "Pinta-App-2026!" },
};

async function signIn(page: Page, who: keyof typeof LOGINS) {
  await page.context().clearCookies();
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email, username or employee no.").fill(LOGINS[who].login);
  await page.getByLabel("Password", { exact: true }).fill(LOGINS[who].password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForLoadState("networkidle");
  if (page.url().includes("/change-password")) throw new Error(`${who}: set mustChangePassword=false for the demo logins first (npx tsx tests/e2e/reset-accounts.ts against the demo database).`);
}

async function shot(page: Page, path: string, file: string) {
  await page.goto(`${BASE}${path}`);
  await page.waitForLoadState("networkidle");
  // Hide the development-only Next.js badge
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/${file}.png`, fullPage: false });
  console.info(`${file}.png`);
}

async function main() {
  const browser = await chromium.launch();
  const desk = await browser.newPage({ viewport: { width: 1366, height: 860 }, colorScheme: "light" });
  await signIn(desk, "admin");
  // Safety: refuse unless this Pinta holds the demo dataset (60 fictional employees; CPPMI has far fewer)
  await desk.goto(`${BASE}/admin/hr/employees`);
  await desk.waitForLoadState("networkidle");
  const text = await desk.locator("main").innerText();
  if (!/All active\s+60/.test(text)) throw new Error("This Pinta isn't using the demo database. Aborting: guide screenshots must show fictional data only.");
  await shot(desk, "/admin", "admin-dashboard");
  await desk.goto(`${BASE}/admin/hr/employees`);
  await desk.waitForLoadState("networkidle");
  const first = desk.getByRole("link", { name: /DEMO-|, / }).first();
  const href = await first.getAttribute("href");
  if (href) await shot(desk, href, "admin-employee");
  await shot(desk, "/admin/payroll", "admin-payroll");
  await signIn(desk, "engineering");
  await shot(desk, "/engineering/inbox", "engineering-inbox");
  await shot(desk, "/engineering/jobs", "engineering-job");
  await signIn(desk, "it");
  await shot(desk, "/it/users", "it-users");
  const phone = await browser.newPage({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  await signIn(phone, "applicator");
  await shot(phone, "/me", "applicator-home");
  await shot(phone, "/me/leave", "applicator-leave");
  await browser.close();
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
