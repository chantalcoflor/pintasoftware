import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BASE_ENV = { DATABASE_URL: "postgres://test@localhost/test", AUTH_SECRET: "test-auth-secret-0123456789", DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), APP_URL: "https://pinta.example" };
const CHANNEL_ENV = {
  META_APP_SECRET: "meta",
  WHATSAPP_TOKEN: "wa-token",
  WHATSAPP_PHONE_NUMBER_ID: "123",
  WHATSAPP_VERIFY_TOKEN: "verify",
  MESSENGER_PAGE_TOKEN: "page token",
  VIBER_BOT_TOKEN: "viber",
  SMTP_USER: "inbox@cppmi.test",
  SMTP_PASSWORD: "app-password",
  WEBSITE_API_BASE: "https://www.cppmi.test/api/v1/",
  WEBSITE_API_KEY: "site-key",
};

const dbMock = vi.hoisted(() => ({ outbox: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() } }));
vi.mock("@/lib/db", () => ({ db: dbMock }));
const mailer = vi.hoisted(() => ({ sent: [] as Array<Record<string, unknown>> }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail: async (m: Record<string, unknown>) => (mailer.sent.push(m), { messageId: "<abc@mail>" }) }) } }));

const calls: Array<{ url: string; init: RequestInit }> = [];
let reply: { status: number; body: unknown } = { status: 200, body: {} };

async function freshEnv(withChannels: boolean) {
  for (const k of Object.keys(CHANNEL_ENV)) delete process.env[k];
  Object.assign(process.env, BASE_ENV, withChannels ? CHANNEL_ENV : {});
  (await import("@/lib/env")).resetEnvCache();
}

beforeEach(async () => {
  vi.clearAllMocks();
  calls.length = 0;
  mailer.sent.length = 0;
  reply = { status: 200, body: {} };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(reply.body === null ? "" : JSON.stringify(reply.body), { status: reply.status });
  }));
  await freshEnv(true);
});
afterEach(() => vi.unstubAllGlobals());

describe("channel adapters", () => {
  it("send WhatsApp text and templates, Messenger, Viber and e-mail", async () => {
    const s = await import("@/lib/integrations/channels/send");
    reply.body = { messages: [{ id: "wamid.1" }] };
    expect(await s.sendWhatsApp({ to: "+639171234567", text: "Hi" })).toBe("wamid.1");
    expect(calls[0]!.url).toBe("https://graph.facebook.com/v21.0/123/messages");
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ to: "639171234567", type: "text" });
    await s.sendWhatsApp({ to: "639171234567", template: { name: "followup", language: "en", params: ["Ana"] } });
    expect(JSON.parse(String(calls[1]!.init.body)).template.components[0].parameters[0].text).toBe("Ana");

    reply.body = { message_id: "m.1" };
    expect(await s.sendMessenger({ to: "psid", text: "Hi" }, { humanAgent: true })).toBe("m.1");
    expect(calls[2]!.url).toContain("access_token=page%20token");
    expect(JSON.parse(String(calls[2]!.init.body)).tag).toBe("HUMAN_AGENT");

    reply.body = { status: 0, message_token: 42 };
    expect(await s.sendViber({ to: "v1", text: "Hi" })).toBe("42");
    reply.body = { status: 10, status_message: "Webhook not set" };
    await expect(s.sendViber({ to: "v1", text: "Hi" })).rejects.toMatchObject({ permanent: false });

    expect(await s.sendCustomerEmail({ to: "c@x", text: "Hello", inReplyTo: "<q@x>", references: ["<q@x>"] })).toBe("abc@mail");
    expect(mailer.sent[0]).toMatchObject({ to: "c@x", inReplyTo: "<q@x>" });
  });

  it("classifies provider errors as permanent or retryable", async () => {
    const s = await import("@/lib/integrations/channels/send");
    reply = { status: 400, body: { error: { message: "Invalid parameter" } } };
    await expect(s.sendWhatsApp({ to: "1", text: "x" })).rejects.toMatchObject({ message: "Invalid parameter", permanent: true });
    reply = { status: 429, body: null };
    await expect(s.sendMessenger({ to: "1", text: "x" })).rejects.toMatchObject({ message: "HTTP 429", permanent: false });
  });

  it("refuses channels without credentials and reports which are connected", async () => {
    const s = await import("@/lib/integrations/channels/send");
    for (const c of ["WHATSAPP", "MESSENGER", "VIBER", "EMAIL", "WEBSITE_FORM"]) expect(s.channelConfigured(c)).toBe(true);
    expect(s.channelConfigured("SMS")).toBe(false);
    await freshEnv(false);
    await expect(s.sendWhatsApp({ to: "1", text: "x" })).rejects.toBeInstanceOf(s.ChannelNotConfigured);
    await expect(s.sendMessenger({ to: "1" })).rejects.toThrow("isn't connected");
    await expect(s.sendViber({ to: "1" })).rejects.toThrow("isn't connected");
    await expect(s.sendCustomerEmail({ to: "1" })).rejects.toThrow("isn't connected");
    expect(s.channelConfigured("WHATSAPP")).toBe(false);
  });
});

describe("website API client", () => {
  it("calls /api/v1 with the key and surfaces API errors", async () => {
    const w = await import("@/lib/integrations/website/client");
    reply.body = { data: [1] };
    expect(await w.websiteFetch({ method: "GET", path: "/orders" })).toEqual({ data: [1] });
    expect(calls[0]!.url).toBe("https://www.cppmi.test/api/v1/orders");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer site-key");
    reply = { status: 404, body: { error: { code: "not_found", message: "No such order" } } };
    await expect(w.websiteFetch({ method: "GET", path: "/orders/x" })).rejects.toMatchObject({ status: 404, code: "not_found" });
    await freshEnv(false);
    await expect(w.websiteFetch({ method: "GET", path: "/x" })).rejects.toThrow("not configured");
  });

  it("queues writes in the outbox, retries with backoff, and gives up on permanent errors", async () => {
    const w = await import("@/lib/integrations/website/client");
    dbMock.outbox.create.mockResolvedValue({ id: "o1" });
    dbMock.outbox.findUnique.mockResolvedValue({ id: "o1", kind: "WEBSITE_API", status: "PENDING", attempts: 0, payload: { method: "PUT", path: "/settings/announcement", body: {} } });
    reply.body = { ok: true };
    expect(await w.setWebsiteAnnouncement({ enabled: true, text: "Holiday hours" })).toBe("o1");
    expect(dbMock.outbox.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "SENT" }) }));
    reply = { status: 503, body: null };
    expect(await w.deliverWebsiteOutbox("o1")).toBe(false);
    expect(dbMock.outbox.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "PENDING" }) }));
    reply = { status: 422, body: { error: { message: "Bad" } } };
    expect(await w.deliverWebsiteOutbox("o1")).toBe(false);
    expect(dbMock.outbox.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
    dbMock.outbox.findUnique.mockResolvedValueOnce({ status: "SENT", kind: "WEBSITE_API" });
    expect(await w.deliverWebsiteOutbox("o1")).toBe(false);
  });
});

describe("staff e-mail", () => {
  it("prints instead of sending when SMTP isn't set, and adds the Pinta subject prefix", async () => {
    const { sendMail } = await import("@/lib/email");
    expect(await sendMail({ to: "a@x", subject: "Leave approved", text: "ok", attachments: [{ filename: "r.xlsx", content: Buffer.from("x") }] })).toEqual({ delivered: true });
    expect(mailer.sent[0]).toMatchObject({ subject: "Pinta: Leave approved" });
    await freshEnv(false);
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
    expect(await sendMail({ to: ["a@x", "b@x"], subject: "Pinta: Test", text: "ok" })).toEqual({ delivered: false });
    expect(log.mock.calls[0]![0]).toContain("To: a@x, b@x");
    log.mockRestore();
  });

  it("environment helpers report each integration", async () => {
    const env = await import("@/lib/env");
    expect([env.isEmailConfigured(), env.isImapConfigured(), env.isWebsiteApiConfigured(), env.isWhatsAppConfigured(), env.isMessengerConfigured(), env.isViberConfigured(), env.isPushConfigured()]).toEqual([true, false, true, true, true, true, false]);
    expect(() => env.parseServerEnv({})).toThrow("Invalid environment variables");
  });
});
