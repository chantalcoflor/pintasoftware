import { expect, test } from "@playwright/test";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/**
 * Every role: open every link in its sidebar and fail on any server error,
 * crash screen or missing page heading. Catches broken pages across stages.
 */
for (const [role, acc] of Object.entries(E2E_ACCOUNTS)) {
  test(`${role}: every sidebar page loads`, async ({ page }) => {
    test.setTimeout(600_000);
    const problems: string[] = [];
    page.on("pageerror", (err) => problems.push(`JS error on ${page.url()}: ${err.message}`));
    await signIn(page, acc.login, acc.password);
    await expectPath(page, acc.home);
    // Open every collapsed sidebar group so all reachable pages are visited.
    const collapsed = page.locator('[data-slot="sidebar"] button[aria-expanded="false"]');
    while (await collapsed.count()) await collapsed.first().click();
    const hrefs = await page
      .locator('[data-slot="sidebar"] a[href^="/"]')
      .evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")!))]);
    expect(hrefs.length).toBeGreaterThan(3);
    for (const href of hrefs) {
      const res = await page.goto(href);
      const status = res?.status() ?? 0;
      if (status >= 500) problems.push(`${href} → HTTP ${status}`);
      const body = await page.locator("body").innerText();
      if (/Application error|Unhandled Runtime Error|Internal Server Error/i.test(body))
        problems.push(`${href} → error screen`);
      const heading = page.locator("main h1, [data-slot='sidebar-inset'] h1").first();
      if (!(await heading.isVisible().catch(() => false)))
        problems.push(`${href} → no page heading`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
}
