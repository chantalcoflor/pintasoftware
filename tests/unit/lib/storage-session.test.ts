import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const STORE = mkdtempSync(join(tmpdir(), "pinta-uploads-"));
process.env.STORAGE_DIR = STORE;
Object.assign(process.env, { DATABASE_URL: "postgres://test@localhost/test", AUTH_SECRET: "test-auth-secret-0123456789", DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), APP_URL: "https://pinta.example" });

const dbMock = vi.hoisted(() => ({
  upload: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "up1", ...data })), findUnique: vi.fn(), delete: vi.fn() },
  session: { create: vi.fn(), findUnique: vi.fn(), delete: vi.fn(async () => ({})), update: vi.fn(async () => ({})), deleteMany: vi.fn() },
  user: { findUnique: vi.fn() },
  passwordResetToken: { create: vi.fn() },
  auditLog: { create: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: dbMock }));
const limit = vi.hoisted(() => ({ ok: true }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: vi.fn(async () => limit.ok) }));
const scan = vi.hoisted(() => ({ clean: true }));
vi.mock("@/lib/malware-scan", () => ({ scanUpload: vi.fn(async () => scan) }));
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: (k: string, v: string) => jar.set(k, v), delete: (k: string) => jar.delete(k) }),
  headers: async () => ({ get: () => null }),
}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
const mails = vi.hoisted(() => [] as Array<{ to: string; text: string }>);
vi.mock("@/lib/email", () => ({ sendMail: vi.fn(async (m: { to: string; text: string }) => (mails.push(m), { delivered: true })) }));

const PDF = Buffer.from("%PDF-1.4\n%test\n");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const file = (buf: Buffer, name: string) => new File([new Uint8Array(buf)], name);

beforeEach(() => {
  vi.clearAllMocks();
  jar.clear();
  mails.length = 0;
  limit.ok = true;
  scan.clean = true;
});
afterAll(() => rmSync(STORE, { recursive: true, force: true }));

describe("uploads", () => {
  it("recognises files by their bytes, not their names", async () => {
    const { sniffMime } = await import("@/lib/uploads");
    expect(sniffMime(PDF)).toBe("application/pdf");
    expect(sniffMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffMime(PNG)).toBe("image/png");
    expect(sniffMime(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(sniffMime(Buffer.from("0000ftypheic0000"))).toBe("image/heic");
    expect(sniffMime(Buffer.from("MZ executable"))).toBeNull();
  });

  it("stores an allowed file, reads it back and removes it", async () => {
    const { readBlob, removeUpload, saveUpload, saveGenerated } = await import("@/lib/uploads");
    const up = await saveUpload(file(PDF, "con tract?.pdf"), { ownerId: "u1", folder: "employees/e1" });
    expect(up).toMatchObject({ mime: "application/pdf", ownerId: "u1", sensitivity: "CONFIDENTIAL", originalName: "con tract_.pdf" });
    expect((await readBlob(up.storageKey as string)).equals(PDF)).toBe(true);
    const gen = await saveGenerated(PNG, { name: "q r.png", mime: "image/png", ownerId: null, folder: "x", sensitivity: "NORMAL" });
    expect(gen.storageKey).toMatch(/^x\/\d{4}-\d{2}\/.+-q_r\.png$/);
    dbMock.upload.findUnique.mockResolvedValueOnce(up).mockResolvedValueOnce(null);
    await removeUpload("up1");
    await expect(readBlob(up.storageKey as string)).rejects.toThrow();
    await removeUpload("missing");
  });

  it("refuses empty, oversized, disguised, throttled and infected files", async () => {
    const { saveUpload } = await import("@/lib/uploads");
    await expect(saveUpload(file(Buffer.alloc(0), "a.pdf"), { ownerId: "u1", folder: "f" })).rejects.toThrow("Choose a file.");
    await expect(saveUpload(file(Buffer.alloc(10 * 1024 * 1024 + 1), "a.pdf"), { ownerId: "u1", folder: "f" })).rejects.toThrow("up to 10 MB");
    await expect(saveUpload(file(Buffer.from("not a pdf"), "a.pdf"), { ownerId: "u1", folder: "f" })).rejects.toThrow("Only PDF");
    limit.ok = false;
    await expect(saveUpload(file(PDF, "a.pdf"), { ownerId: "u1", folder: "f" })).rejects.toThrow("Too many uploads");
    limit.ok = true;
    scan.clean = false;
    await expect(saveUpload(file(PDF, "a.pdf"), { ownerId: null, folder: "f" })).rejects.toThrow("virus scan");
  });

  it("never writes outside the storage folder", async () => {
    const { readBlob } = await import("@/lib/uploads");
    await expect(readBlob("../../etc/passwd")).rejects.toThrow("Invalid storage key");
  });
});

describe("sessions", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "s1",
    expires: new Date(Date.now() + 60_000),
    absoluteExpiry: new Date(Date.now() + 120_000),
    rememberDevice: false,
    lastActivityAt: new Date(Date.now() - 10 * 60_000),
    twoFactorPassed: true,
    user: { id: "u1", name: null, email: "a@x", username: "ana", roleKey: "APPLICATOR", employeeId: "e1", mustChangePassword: false, twoFactorEnabled: false, isActive: true, role: { label: "Employee", homePath: "/me", permissions: [{ permissionKey: "me.leave" }] }, employee: { employeeNo: "1", departmentId: "d", firstName: "Ana", lastName: "Cruz" } },
    ...over,
  });

  it("creates a session cookie holding a token the database stores only hashed", async () => {
    const { createSession } = await import("@/lib/auth/session");
    await createSession("u1", false, false);
    const token = jar.get("pinta_session")!;
    expect(token.length).toBeGreaterThan(30);
    const stored = dbMock.session.create.mock.calls[0]![0].data.sessionToken as string;
    expect(stored).not.toBe(token);
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    await createSession("u1", true, true);
    expect(dbMock.session.create.mock.calls[1]![0].data.rememberDevice).toBe(true);
  });

  it("reads the session, slides the idle timeout, and drops expired or deactivated ones", async () => {
    const { getSession } = await import("@/lib/auth/session");
    expect(await getSession()).toBeNull();
    jar.set("pinta_session", "tok");
    dbMock.session.findUnique.mockResolvedValueOnce(null);
    expect(await getSession()).toBeNull();
    dbMock.session.findUnique.mockResolvedValueOnce(row());
    const s = await getSession();
    expect(s?.user).toMatchObject({ name: "Ana Cruz", homePath: "/me", employeeNo: "1" });
    expect(s?.user.permissions.has("me.leave")).toBe(true);
    expect(dbMock.session.update).toHaveBeenCalled();
    dbMock.session.findUnique.mockResolvedValueOnce(row({ expires: new Date(Date.now() - 1) }));
    expect(await getSession()).toBeNull();
    dbMock.session.findUnique.mockResolvedValueOnce(row({ user: { ...row().user, isActive: false } }));
    expect(await getSession()).toBeNull();
    expect(dbMock.session.delete).toHaveBeenCalledTimes(2);
  });

  it("marks 2FA passed, signs out and revokes other sessions", async () => {
    const { destroySession, markTwoFactorPassed, revokeAllSessions } = await import("@/lib/auth/session");
    await markTwoFactorPassed("s1");
    expect(dbMock.session.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { twoFactorPassed: true } });
    jar.set("pinta_session", "tok");
    await destroySession();
    expect(jar.has("pinta_session")).toBe(false);
    await revokeAllSessions("u1", "s1");
    expect(dbMock.session.deleteMany).toHaveBeenLastCalledWith({ where: { userId: "u1", id: { not: "s1" } } });
    await revokeAllSessions("u1");
    expect(dbMock.session.deleteMany).toHaveBeenLastCalledWith({ where: { userId: "u1" } });
  });
});

describe("password reset links", () => {
  it("go only to the account's own address, never to an inactive account", async () => {
    const { issuePasswordReset } = await import("@/lib/auth/password-reset");
    dbMock.user.findUnique.mockResolvedValueOnce({ email: "owner@cppmi.test", isActive: true });
    await issuePasswordReset("u1", "it1");
    expect(mails).toHaveLength(1);
    expect(mails[0]!.to).toBe("owner@cppmi.test");
    expect(mails[0]!.text).toMatch(/https:\/\/pinta\.example\/reset-password\/[\w-]+/);
    dbMock.user.findUnique.mockResolvedValueOnce({ email: "x@y", isActive: false });
    await issuePasswordReset("u2", null);
    expect(mails).toHaveLength(1);
  });
});
