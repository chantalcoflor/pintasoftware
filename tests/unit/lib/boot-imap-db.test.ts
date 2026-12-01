import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY = Buffer.alloc(32, 7).toString("base64");
Object.assign(process.env, { DATABASE_URL: "postgres://test@localhost/test", AUTH_SECRET: "test-auth-secret-0123456789", DATA_ENCRYPTION_KEY: KEY });

// ── pg (boot module) ────────────────────────────────────────────────────────
const pgState = vi.hoisted(() => ({ rows: [] as unknown[], queries: [] as Array<[string, unknown[]]>, fail: false }));
vi.mock("pg", () => ({
  default: {
    Client: class {
      async connect() {
        if (pgState.fail) throw new Error("down");
      }
      async query(text: string, values: unknown[] = []) {
        pgState.queries.push([text, values]);
        return { rows: pgState.rows };
      }
      async end() {}
    },
  },
}));

// ── IMAP ────────────────────────────────────────────────────────────────────
const imap = vi.hoisted(() => ({ messages: [] as Array<{ uid: number; source: Buffer }>, released: 0 }));
vi.mock("imapflow", () => ({
  ImapFlow: class {
    async connect() {}
    async getMailboxLock() {
      return { release: () => void imap.released++ };
    }
    async *fetch() {
      for (const m of imap.messages) yield m;
    }
    async logout() {}
  },
}));
const dbMock = vi.hoisted(() => ({
  syncCursor: { findUnique: vi.fn(), upsert: vi.fn() },
  conversation: { findFirst: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: dbMock }));
const ingested = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("@/modules/inbox/service", () => ({ ingestInbound: vi.fn(async (i: Record<string, unknown>) => void ingested.push(i)) }));
vi.mock("@/lib/uploads", () => ({ saveGenerated: vi.fn(async () => ({ id: "up1" })) }));

const eml = (from: string, subject: string, body: string, extra = "") =>
  Buffer.from([`From: ${from}`, "To: inbox@cppmi.test", `Subject: ${subject}`, "Message-ID: <m1@mail.test>", ...(extra ? [extra] : []), "Content-Type: text/plain", "", body].join("\r\n"));

beforeEach(async () => {
  vi.clearAllMocks();
  pgState.rows = [];
  pgState.queries = [];
  pgState.fail = false;
  imap.messages = [];
  ingested.length = 0;
});

describe("boot", () => {
  it("loads stored secrets that the environment doesn't set, skipping bad ones", async () => {
    const { encryptField } = await import("@/lib/crypto");
    const { loadStoredSecrets } = await import("@/lib/boot/node");
    const enc = (s: string) => Buffer.from(encryptField(s, KEY)).toString("base64");
    process.env.SMTP_USER = "from-env@cppmi.test";
    delete process.env.VIBER_BOT_TOKEN;
    delete process.env.ANTHROPIC_API_KEY;
    pgState.rows = [
      { key: "secret.VIBER_BOT_TOKEN", value: { enc: enc("viber-from-db") } },
      { key: "secret.SMTP_USER", value: { enc: enc("db@cppmi.test") } },
      { key: "secret.ANTHROPIC_API_KEY", value: { enc: enc("sk-test") } },
      { key: "secret.NOT_ALLOWED", value: { enc: enc("x") } },
      { key: "secret.IMAP_USER", value: { enc: "garbage" } },
    ];
    await loadStoredSecrets();
    expect(process.env.VIBER_BOT_TOKEN).toBe("viber-from-db");
    expect(process.env.ANTHROPIC_API_KEY).toBe("sk-test");
    expect(process.env.SMTP_USER).toBe("from-env@cppmi.test");
    expect(process.env.NOT_ALLOWED).toBeUndefined();
    delete process.env.VIBER_BOT_TOKEN;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.SMTP_USER;
  });

  it("logs server errors redacted, and survives a database outage", async () => {
    const { logServerError } = await import("@/lib/boot/node");
    await logServerError("Failed for ana@x.com", "at x (09171234567)", "/me", "req1");
    const [, values] = pgState.queries.at(-1)!;
    expect(values).toEqual(["req1", "/me", "Failed for [email]", "at x ([phone])"]);
    pgState.fail = true;
    await expect(logServerError("x", undefined, undefined, undefined)).resolves.toBeUndefined();
  });
});

describe("IMAP polling", { timeout: 60_000 }, () => {
  it("skips when the mailbox isn't configured", async () => {
    delete process.env.IMAP_USER;
    (await import("@/lib/env")).resetEnvCache();
    const { pollMailbox } = await import("@/lib/integrations/channels/imap");
    expect(await pollMailbox()).toEqual({ skipped: true });
  });

  it("turns new customer mail into inbox messages and ignores our own and the website's notifications", async () => {
    Object.assign(process.env, { IMAP_USER: "inbox@cppmi.test", IMAP_PASSWORD: "pw" });
    (await import("@/lib/env")).resetEnvCache();
    const { pollMailbox } = await import("@/lib/integrations/channels/imap");
    dbMock.syncCursor.findUnique.mockResolvedValue({ cursor: "10" });
    dbMock.conversation.findFirst.mockResolvedValue(null);
    imap.messages = [
      { uid: 9, source: eml("Old <old@x.test>", "old", "seen already") },
      { uid: 11, source: eml("Ana Cruz <ana@customer.test>", "Roof coating quote", "Hi, how much for 200 sqm?\n\nOn Mon, someone wrote:\n> old") },
      { uid: 12, source: eml("Pinta <inbox@cppmi.test>", "our own copy", "x") },
    ];
    expect(await pollMailbox()).toEqual({ count: 1 });
    expect(ingested[0]).toMatchObject({ channel: "EMAIL", customer: { name: "Ana Cruz", email: "ana@customer.test" }, subject: "Roof coating quote", createLead: true });
    expect(String(ingested[0]!.body)).toContain("how much for 200 sqm");
    expect(dbMock.syncCursor.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ cursor: "12" }) }));
    expect(imap.released).toBe(1);
  });
});

describe("database client", () => {
  it("needs DATABASE_URL and reuses one client in development", async () => {
    vi.doUnmock("@/lib/db");
    vi.resetModules();
    vi.doMock("@prisma/adapter-pg", () => ({ PrismaPg: class {} }));
    vi.doMock("@/generated/prisma/client", () => ({ PrismaClient: class {} }));
    const url = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    (globalThis as { prisma?: unknown }).prisma = undefined;
    await expect(import("@/lib/db")).rejects.toThrow("DATABASE_URL is not set");
    process.env.DATABASE_URL = url;
    process.env.DATABASE_POOL_MAX = "1";
    vi.resetModules();
    const a = (await import("@/lib/db")).db;
    vi.resetModules();
    const b = (await import("@/lib/db")).db;
    expect(a).toBe(b);
  });
});
