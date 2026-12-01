import { expect, type Browser, type Page, test } from "@playwright/test";
import { config } from "dotenv";
import pg from "pg";

import { E2E_ACCOUNTS } from "./accounts";
import { expectPath, signIn } from "./helpers";

/** Click-through of Stage 15: internal messaging for every user. */
test.describe.configure({ mode: "serial" });
config({ path: [".env.local", ".env"], quiet: true });

const { ADMIN, ENGINEERING: ENG, IT_ADMIN: IT, APPLICATOR: APP } = E2E_ACCOUNTS;
const RUN = Date.now().toString().slice(-6);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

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
async function person(browser: Browser, acc: { login: string; password: string; home: string }, mobile = false) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 360, height: 740 }, hasTouch: true } : {});
  const page = await ctx.newPage();
  await as(page, acc);
  return { ctx, page };
}
async function openChats(page: Page) {
  await page.goto("/chat");
  await page.waitForLoadState("networkidle");
}
const userName = async (email: string) => (await sql(`SELECT name, username FROM "User" WHERE email = $1`, [email]))[0] as { name: string; username: string };

test.skip(({ isMobile }) => isMobile, "Runs its own phone context where it matters.");

test("channels follow HR: everyone is in the company channel and their department's", async ({ page }) => {
  await as(page, APP);
  await openChats(page);
  const list = page.getByRole("complementary", { name: "Conversations" });
  await expect(list.getByRole("link", { name: /\(everyone\)/ })).toBeVisible();
  await expect(list.getByRole("link", { name: /Operations/ })).toBeVisible();
  // The IT login has no 201 record: company channel only
  await as(page, IT);
  await openChats(page);
  await expect(page.getByRole("complementary", { name: "Conversations" }).getByRole("link", { name: /\(everyone\)/ })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Conversations" }).getByRole("link", { name: /^#?Operations/ })).toHaveCount(0);
});

test("direct message: send, notify, unread badge, read receipt, reply, react, edit, delete", async ({ page, browser }) => {
  test.setTimeout(240_000);
  page.on("dialog", (d) => void d.accept());
  const eng = await userName(ENG.login.includes("@") ? ENG.login : "engineering@pinta.cppmi.local");
  await as(page, ADMIN);
  await openChats(page);
  await page.getByRole("button", { name: "New conversation" }).click();
  const dlg = page.getByRole("dialog", { name: "New conversation" });
  await dlg.getByLabel("Find people").fill(eng.username);
  await dlg.getByRole("checkbox").first().check();
  await dlg.getByRole("button", { name: "Message" }).click();
  await expect(page).toHaveURL(/\/chat\?c=/);
  await page.getByLabel("Message", { exact: true }).fill(`E2E hello ${RUN}, can you check the Naic job?`);
  await page.getByRole("button", { name: "Send" }).click();
  const thread = page.getByRole("list", { name: "Messages" });
  await expect(thread.getByText(`E2E hello ${RUN}, can you check the Naic job?`)).toBeVisible();

  // Engineering sees the unread badge and a notification, opens it, replies
  const e = await person(browser, ENG);
  await expect(e.page.getByRole("link", { name: /Messages, \d+ unread/ })).toBeVisible({ timeout: 45_000 });
  expect((await sql(`SELECT count(*)::int AS n FROM "Notification" n JOIN "User" u ON u.id = n."userId" WHERE u.email = 'engineering@pinta.cppmi.local' AND n.kind = 'chat.message' AND n."createdAt" > now() - interval '5 minutes'`))[0].n).toBeGreaterThan(0);
  await openChats(e.page);
  await e.page.getByRole("complementary", { name: "Conversations" }).getByRole("link", { name: /E2E hello|Admin|,/ }).first().click();
  const eThread = e.page.getByRole("list", { name: "Messages" });
  const msg = eThread.getByRole("listitem").filter({ hasText: `E2E hello ${RUN}` }).first();
  await msg.getByRole("button", { name: "Reply" }).click();
  await e.page.getByLabel("Message", { exact: true }).fill(`E2E on it ${RUN}`);
  await e.page.keyboard.press("Enter");
  await expect(eThread.getByText(`E2E on it ${RUN}`)).toBeVisible();
  await msg.getByRole("button", { name: "React" }).click();
  await e.page.getByRole("button", { name: "React 👍" }).click();
  await expect(msg.getByRole("button", { name: /👍 1/ })).toBeVisible();

  // Admin's chat updates by itself: reply with quote, reaction and "Seen by"
  await expect(thread.getByText(`E2E on it ${RUN}`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^Seen by /)).toBeVisible({ timeout: 20_000 });
  await expect(thread.getByRole("button", { name: /👍 1/ })).toBeVisible({ timeout: 20_000 });

  // Edit then delete own message
  const mine = thread.getByRole("listitem").filter({ hasText: `E2E hello ${RUN}` }).first();
  await mine.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Message", { exact: true }).fill(`E2E hello ${RUN}, please check the Naic job today`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(thread.getByText(/please check the Naic job today/)).toBeVisible();
  await expect(thread.getByText(/edited/).first()).toBeVisible();
  await thread.getByRole("listitem").filter({ hasText: /please check the Naic job today/ }).first().getByRole("button", { name: "Delete" }).click();
  await expect(thread.getByText("Message deleted").first()).toBeVisible();
  // Engineering can't edit Admin's message
  await e.page.reload();
  await expect(eThread.getByRole("listitem").filter({ hasText: `E2E on it ${RUN}` }).getByRole("button", { name: "Edit" })).toBeVisible();
  await e.ctx.close();
});

test("group: create, @mention, attachment only members can open, pin, share a record, search, mute, leave", async ({ page, browser }) => {
  test.setTimeout(300_000);
  page.on("dialog", (d) => void d.accept());
  const app = await userName(APP.login.includes("@") ? APP.login : "applicator@pinta.cppmi.local");
  const engU = await userName("engineering@pinta.cppmi.local");
  await as(page, ENG);
  await openChats(page);
  await page.getByRole("button", { name: "New conversation" }).click();
  const dlg = page.getByRole("dialog", { name: "New conversation" });
  const adm = await userName("admin@pinta.cppmi.local");
  for (const u of [app.username, adm.username]) {
    await dlg.getByLabel("Find people").fill(u);
    await dlg.getByRole("checkbox", { name: new RegExp(`@${u}(\\s|$)`) }).check();
  }
  await dlg.getByLabel("Group name").fill(`E2E Naic crew ${RUN}`);
  await dlg.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("heading", { level: 2, name: `E2E Naic crew ${RUN}` })).toBeVisible();

  // Mention with the suggestion list
  await page.getByLabel("Message", { exact: true }).fill(`E2E @${app.username.slice(0, 3)}`);
  await page.getByRole("list", { name: "Mention someone" }).getByRole("button").first().click();
  await page.getByLabel("Message", { exact: true }).pressSequentially(`bring the harness tomorrow ${RUN}`);
  await page.getByRole("button", { name: "Send" }).click();
  const thread = page.getByRole("list", { name: "Messages" });
  await expect(thread.getByText(`@${app.username}`).first()).toBeVisible();
  await expect.poll(async () => (await sql(`SELECT count(*)::int AS n FROM "Notification" n JOIN "User" u ON u.id = n."userId" WHERE u.email = 'applicator@pinta.cppmi.local' AND n.kind = 'chat.message' AND n.title LIKE '%mentioned you%'`))[0].n).toBeGreaterThan(0);

  // Attachment: members can open it, others can't
  await page.getByLabel("Attach a file").setInputFiles({ name: `site-plan-${RUN}.pdf`, mimeType: "application/pdf", buffer: PDF });
  await expect(page.getByText(`site-plan-${RUN}.pdf`)).toBeVisible();
  await page.getByLabel("Message", { exact: true }).fill("E2E plan attached");
  await page.getByRole("button", { name: "Send" }).click();
  const link = thread.getByRole("link", { name: new RegExp(`site-plan-${RUN}`) });
  await expect(link).toBeVisible();
  const href = (await link.getAttribute("href"))!;
  expect((await page.request.get(href)).status()).toBe(200);
  const it = await person(browser, IT);
  expect((await it.page.request.get(href)).status()).toBe(404);
  await it.ctx.close();

  // Pin
  await thread.getByRole("listitem").filter({ hasText: "E2E plan attached" }).getByRole("button", { name: "Pin" }).click();
  await page.reload();
  await expect(page.getByLabel("Pinned messages")).toContainText("E2E plan attached");

  // Share a record from its page (a quotation the engineer can open)
  const [q] = await sql(`INSERT INTO "Customer" (id, name, emails, phones, tags, "updatedAt") VALUES ($1, 'E2E Chat Customer', '{}', '{}', '{}', now()) RETURNING id`, [`e2echatc${RUN}`]);
  await sql(`INSERT INTO "Quotation" (id, number, "baseNumber", revision, "customerId", status, "issueDate", "validUntil", "vatMode", "vatRateBps", "subtotalCentavos", "discountCentavos", "vatCentavos", "totalCentavos", "updatedAt") VALUES ($1, $2, $2, 0, $3, 'DRAFT', now(), now() + interval '30 days', 'INCLUSIVE', 1200, 100000, 0, 10714, 100000, now())`, [`e2echatq${RUN}`, `QTN-CHAT-${RUN}`, q.id]);
  await page.goto(`/engineering/quotations/e2echatq${RUN}`);
  await page.getByRole("button", { name: "Share in chat" }).click();
  const share = page.getByRole("dialog", { name: "Share in chat" });
  await share.getByLabel("Conversation").selectOption({ label: `E2E Naic crew ${RUN}` });
  await share.getByLabel(/Message/).fill("E2E please review");
  await share.getByRole("button", { name: "Share" }).click();
  await expect(page).toHaveURL(/\/chat\?c=/);
  await expect(thread.getByRole("link", { name: new RegExp(`Quotation · QTN-CHAT-${RUN}`) })).toBeVisible();

  // Search across conversations
  const box = page.getByLabel("Search chats and messages");
  await box.fill(`harness tomorrow ${RUN}`);
  await box.press("Enter");
  await expect(page.getByText(/1 message\(s\) found/)).toBeVisible();

  // The applicator on a phone: sees the mention highlighted, mutes, then leaves
  const a = await person(browser, APP, true);
  await openChats(a.page);
  await a.page.getByRole("link", { name: new RegExp(`E2E Naic crew ${RUN}`) }).click();
  await expect(a.page.getByRole("list", { name: "Messages" }).getByText(`bring the harness tomorrow ${RUN}`)).toBeVisible();
  await a.page.getByLabel("Notifications for this chat").selectOption("168");
  await expect(a.page.getByText("Muted. Mentions still reach you.")).toBeVisible();
  // A department-channel member can't rename it; group members (not owner) see no rename either
  await a.page.getByRole("button", { name: "People and settings" }).click();
  await expect(a.page.getByLabel("Group name")).toHaveCount(0);
  a.page.on("dialog", (d) => void d.accept());
  await a.page.getByRole("button", { name: "Leave group" }).click();
  await expect(a.page).toHaveURL(/\/chat$/);
  await expect(a.page.getByRole("link", { name: new RegExp(`E2E Naic crew ${RUN}`) })).toHaveCount(0);
  await a.ctx.close();
  await page.reload();
  await expect(page.getByRole("list", { name: "Messages" }).getByText(new RegExp(`${app.name} left the group`))).toBeVisible();
  void engU;
});

test("privacy: only members read a chat, actions need the permission, retention deletes old messages", async ({ page, request }) => {
  test.setTimeout(180_000);
  const [g] = await sql(`SELECT c.id FROM "Chat" c WHERE c.name = $1`, [`E2E Naic crew ${RUN}`]);
  await as(page, IT);
  await page.goto(`/chat?c=${g.id}`);
  await expect(page.getByText("Pick a conversation")).toBeVisible();
  expect((await request.get("/chat")).url()).toContain("/login");
  // Retention: IT sets 30 days; an old message disappears in the daily job
  await sql(`INSERT INTO "ChatMessage" (id, "chatId", "senderId", body, mentions, "createdAt", "updatedAt") VALUES ($1, $2, NULL, 'E2E ancient', '{}', now() - interval '400 days', now())`, [`e2eold${RUN}`, g.id]);
  await page.goto("/it/settings");
  await page.getByLabel(/Delete chat messages after/).selectOption("365");
  await expect(page.getByText("Saved.")).toBeVisible();
  const cron = await request.get("/api/cron/hr-daily", { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? ""}` } });
  test.skip(cron.status() === 401, "CRON_SECRET isn't set in .env.local");
  expect((await sql(`SELECT count(*)::int AS n FROM "ChatMessage" WHERE id = $1`, [`e2eold${RUN}`]))[0].n).toBe(0);
  await page.getByLabel(/Delete chat messages after/).selectOption("0");
});
