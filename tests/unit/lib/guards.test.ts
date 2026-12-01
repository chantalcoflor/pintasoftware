import { beforeEach, describe, expect, it, vi } from "vitest";

// ── shared mocks ────────────────────────────────────────────────────────────
const session = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
const dbMock = vi.hoisted(() => ({
  employee: { findUnique: vi.fn() },
  rateLimitBucket: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
  auditLog: { create: vi.fn() },
  jobRun: { create: vi.fn(), update: vi.fn() },
  notification: { createMany: vi.fn() },
  user: { findMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session.current }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
const headerMap = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ headers: async () => ({ get: (k: string) => headerMap.get(k) ?? null }) }));
const sent = vi.hoisted(() => [] as unknown[]);
vi.mock("@/lib/email", () => ({ sendMail: vi.fn(async (m: unknown) => (sent.push(m), { delivered: true })) }));
const pushed = vi.hoisted(() => [] as unknown[]);
vi.mock("@/lib/push", () => ({ PUSH_KINDS: new Set(["leave.decided"]), sendPush: vi.fn(async (ids: string[], p: unknown) => (pushed.push([ids, p]), ids.length)) }));

const user = (perms: string[], extra: Record<string, unknown> = {}) => ({
  user: { id: "u1", employeeId: "e1", homePath: "/me", mustChangePassword: false, twoFactorEnabled: false, permissions: new Set(perms), ...extra },
  twoFactorPassed: false,
});

beforeEach(() => {
  vi.clearAllMocks();
  headerMap.clear();
  sent.length = 0;
  pushed.length = 0;
});

describe("permissions", () => {
  it("can / canAny / canViewSalary", async () => {
    const { can, canAny, canViewSalary } = await import("@/lib/auth/permissions");
    const u = user(["hr.view"]).user as never;
    expect(can(u, "hr.view")).toBe(true);
    expect(can(null, "hr.view")).toBe(false);
    expect(canAny(u, ["payroll.view", "hr.view"])).toBe(true);
    expect(canViewSalary(u, "e1")).toBe(true);
    expect(canViewSalary(u, "e2")).toBe(false);
  });

  it("requirePermission enforces sign-in, the password and 2FA gates, then the permission", async () => {
    const { AuthError, requirePermission } = await import("@/lib/auth/permissions");
    session.current = null;
    await expect(requirePermission()).rejects.toMatchObject({ status: 401 });
    session.current = user([], { mustChangePassword: true });
    await expect(requirePermission()).rejects.toThrow("Change your password first.");
    session.current = user([], { twoFactorEnabled: true });
    await expect(requirePermission()).rejects.toThrow("Two-factor");
    session.current = user(["me.leave"]);
    await expect(requirePermission("payroll.view")).rejects.toBeInstanceOf(AuthError);
    await expect(requirePermission(["payroll.view", "me.leave"])).resolves.toBe(session.current);
  });

  it("requireUser redirects instead of throwing", async () => {
    const { requireUser } = await import("@/lib/auth/permissions");
    session.current = null;
    await expect(requireUser({ path: "/me/leave" })).rejects.toThrow("REDIRECT /login?next=%2Fme%2Fleave");
    session.current = user([], { mustChangePassword: true });
    await expect(requireUser()).rejects.toThrow("REDIRECT /change-password");
    await expect(requireUser({ path: "/change-password" })).resolves.toBeTruthy();
    session.current = user([], { twoFactorEnabled: true });
    await expect(requireUser()).rejects.toThrow("REDIRECT /two-factor");
    session.current = user(["me.leave"]);
    await expect(requireUser({ permission: "payroll.view" })).rejects.toThrow("REDIRECT /me?denied=1");
    await expect(requireUser({ permission: ["me.leave"] })).resolves.toBe(session.current);
  });

  it("canViewEmployee: own record, HR, or a crew lead for field crew only", async () => {
    const { canViewEmployee } = await import("@/lib/auth/permissions");
    expect(await canViewEmployee(user([]).user as never, "e1")).toBe(true);
    expect(await canViewEmployee(user(["hr.view"]).user as never, "e9")).toBe(true);
    dbMock.employee.findUnique.mockResolvedValueOnce({ isApplicatorField: true }).mockResolvedValueOnce({ isApplicatorField: false });
    expect(await canViewEmployee(user(["hr.crewList"]).user as never, "e9")).toBe(true);
    expect(await canViewEmployee(user(["hr.crewList"]).user as never, "e8")).toBe(false);
    expect(await canViewEmployee(user([]).user as never, "e9")).toBe(false);
  });
});

describe("rate limit", () => {
  it("opens a window, counts within it, and blocks past the limit", async () => {
    const { rateLimit } = await import("@/lib/rate-limit");
    dbMock.$transaction.mockImplementation(async (fn: (tx: typeof dbMock) => unknown) => fn(dbMock));
    dbMock.rateLimitBucket.findUnique.mockResolvedValueOnce(null);
    dbMock.rateLimitBucket.upsert.mockResolvedValueOnce({ count: 1 });
    expect(await rateLimit("k", 2, 1000)).toBe(true);
    dbMock.rateLimitBucket.findUnique.mockResolvedValueOnce({ resetAt: new Date(Date.now() + 1000) });
    dbMock.rateLimitBucket.update.mockResolvedValueOnce({ count: 3 });
    expect(await rateLimit("k", 2, 1000)).toBe(false);
  });
});

describe("cron", () => {
  it("accepts only the exact bearer secret", async () => {
    Object.assign(process.env, { DATABASE_URL: "postgres://test@localhost/test", AUTH_SECRET: "test-auth-secret-0123456789", DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") });
    process.env.CRON_SECRET = "cron-secret-for-tests";
    const { resetEnvCache } = await import("@/lib/env");
    resetEnvCache();
    const { isCronAuthorized } = await import("@/lib/cron/auth");
    const req = (h?: string) => new Request("http://x/api/cron/inbox", { headers: h ? { authorization: h } : {} });
    expect(isCronAuthorized(req("Bearer cron-secret-for-tests"))).toBe(true);
    expect(isCronAuthorized(req("Bearer wrong"))).toBe(false);
    expect(isCronAuthorized(req())).toBe(false);
    delete process.env.CRON_SECRET;
    resetEnvCache();
    expect(isCronAuthorized(req("Bearer cron-secret-for-tests"))).toBe(false);
  });

  it("records job runs, including failures", async () => {
    const { recordJob } = await import("@/lib/cron/record");
    dbMock.jobRun.create.mockResolvedValue({ id: "r1" });
    dbMock.jobRun.update.mockResolvedValue({});
    expect(await recordJob("x", async () => ({ n: 1 }))).toEqual({ n: 1 });
    expect(dbMock.jobRun.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ ok: true }) }));
    await expect(recordJob("x", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(dbMock.jobRun.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ ok: false, error: "boom" }) }));
  });
});

describe("passwords and 2FA", () => {
  it("hashes with argon2id and verifies; bad hashes never throw", async () => {
    const { burnPasswordCheck, hashPassword, verifyPassword } = await import("@/lib/auth/password");
    const h = await hashPassword("Correct-Horse-9!");
    expect(h).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(h, "Correct-Horse-9!")).toBe(true);
    expect(await verifyPassword(h, "wrong")).toBe(false);
    expect(await verifyPassword("not-a-hash", "x")).toBe(false);
    await expect(burnPasswordCheck("anything")).resolves.toBeUndefined();
  }, 30_000);

  it("issues TOTP secrets, QR codes and checks codes", async () => {
    process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const { authenticator } = await import("otplib");
    const { newTotpSecret, totpQrDataUrl, verifyTotp } = await import("@/lib/auth/totp");
    const { secret, encrypted } = newTotpSecret();
    expect(verifyTotp(authenticator.generate(secret), encrypted)).toBe(true);
    expect(verifyTotp("12 34", encrypted)).toBe(false);
    expect(verifyTotp("000000", encrypted)).toBe(authenticator.check("000000", secret));
    expect(await totpQrDataUrl(secret, "a@b.c")).toMatch(/^data:image\/png;base64,/);
  });
});

describe("request metadata, audit and notifications", () => {
  it("reads the client address and agent", async () => {
    const { requestMeta } = await import("@/lib/request");
    headerMap.set("x-forwarded-for", "203.0.113.9, 10.0.0.1");
    headerMap.set("user-agent", "UA");
    expect(await requestMeta()).toEqual({ ip: "203.0.113.9", userAgent: "UA" });
    headerMap.clear();
    headerMap.set("x-real-ip", "198.51.100.2");
    expect((await requestMeta()).ip).toBe("198.51.100.2");
  });

  it("audits with secrets redacted and the request's address", async () => {
    const { audit } = await import("@/lib/audit");
    headerMap.set("x-forwarded-for", "203.0.113.9");
    await audit({ actorId: "u1", action: "UPDATE", entity: "User", entityId: "u2", before: { passwordHash: "x", name: "A" }, after: { tinEnc: new Uint8Array([1]), when: BigInt(5) } });
    expect(dbMock.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ ip: "203.0.113.9", before: { passwordHash: "[redacted]", name: "A" }, after: { tinEnc: "[redacted]", when: "5" } }) });
    await audit({ action: "LOGIN", entity: "User" });
    expect(dbMock.auditLog.create).toHaveBeenLastCalledWith({ data: expect.objectContaining({ actorId: null, entityId: null, before: undefined }) });
  });

  it("notifies in-app, by e-mail (respecting opt-outs) and by push for the right kinds", async () => {
    const { notify, usersWithRoles } = await import("@/lib/notify");
    expect(await notify([], { kind: "x", title: "t" })).toBe(0);
    dbMock.user.findMany.mockResolvedValueOnce([{ email: "a@x", emailPreferences: null }, { email: "b@x", emailPreferences: { "leave.decided": false } }]);
    expect(await notify(["u1", "u2", "u1"], { kind: "leave.decided", title: "Leave approved", email: true })).toBe(2);
    expect(dbMock.notification.createMany).toHaveBeenCalled();
    expect(sent).toHaveLength(1);
    expect(pushed).toHaveLength(1);
    await notify(["u1"], { kind: "other", title: "t" });
    expect(pushed).toHaveLength(1);
    dbMock.user.findMany.mockResolvedValueOnce([{ id: "a" }, { id: "b" }]);
    expect(await usersWithRoles(["ADMIN"])).toEqual(["a", "b"]);
  });

  it("webhook guard: size cap and 401 then 429 for repeated bad signatures", async () => {
    const { rejectSignature, tooLarge } = await import("@/lib/webhook-guard");
    expect(tooLarge("{}")).toBeNull();
    expect(tooLarge("x".repeat(1024 * 1024 + 1))?.status).toBe(413);
    dbMock.$transaction.mockImplementation(async (fn: (tx: typeof dbMock) => unknown) => fn(dbMock));
    dbMock.rateLimitBucket.findUnique.mockResolvedValue({ resetAt: new Date(Date.now() + 1000) });
    dbMock.rateLimitBucket.update.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 21 });
    expect((await rejectSignature("website")).status).toBe(401);
    expect((await rejectSignature("website")).status).toBe(429);
  });

  it("malware scan hook passes files until a scanner is configured", async () => {
    const { scanUpload } = await import("@/lib/malware-scan");
    expect(await scanUpload(Buffer.from("%PDF"), "application/pdf")).toEqual({ clean: true });
  });
});
