import { beforeEach, describe, expect, it, vi } from "vitest";

Object.assign(process.env, { DATABASE_URL: "postgres://test@localhost/test", AUTH_SECRET: "test-auth-secret-0123456789", DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), APP_URL: "https://pinta.example" });

const dbMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), findFirst: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn(async () => ({})) },
  passwordResetToken: { findUnique: vi.fn(), update: vi.fn(async () => ({})) },
  session: { deleteMany: vi.fn(async () => ({})) },
  $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops)),
}));
vi.mock("@/lib/db", () => ({ db: dbMock }));
const audits = vi.hoisted(() => [] as Array<{ action: string }>);
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async (a: { action: string }) => void audits.push(a)) }));
const limit = vi.hoisted(() => ({ ok: true }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: vi.fn(async () => limit.ok) }));
vi.mock("@/lib/request", () => ({ requestMeta: async () => ({ ip: "203.0.113.9", userAgent: "UA" }) }));
const sess = vi.hoisted(() => ({ current: null as null | { id: string; user: Record<string, unknown> }, created: [] as unknown[], passed: [] as string[], destroyed: 0, revoked: [] as unknown[] }));
vi.mock("@/lib/auth/session", () => ({
  getSession: async () => sess.current,
  createSession: async (...a: unknown[]) => void sess.created.push(a),
  destroySession: async () => void sess.destroyed++,
  markTwoFactorPassed: async (id: string) => void sess.passed.push(id),
  revokeAllSessions: async (...a: unknown[]) => void sess.revoked.push(a),
}));
const resets = vi.hoisted(() => [] as unknown[]);
vi.mock("@/lib/auth/password-reset", () => ({ issuePasswordReset: async (...a: unknown[]) => void resets.push(a) }));
const totp = vi.hoisted(() => ({ ok: true }));
vi.mock("@/lib/auth/totp", () => ({ verifyTotp: () => totp.ok, newTotpSecret: () => ({ secret: "S", encrypted: new Uint8Array([1]) }), totpQrDataUrl: async () => "data:image/png;base64,x" }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const PASSWORD = "Pinta-Strong-2026!";
let hash = "";

beforeEach(async () => {
  vi.clearAllMocks();
  audits.length = 0;
  resets.length = 0;
  sess.current = null;
  sess.created.length = 0;
  sess.passed.length = 0;
  sess.destroyed = 0;
  sess.revoked.length = 0;
  limit.ok = true;
  totp.ok = true;
  hash ||= await (await import("@/lib/auth/password")).hashPassword(PASSWORD);
});

const account = (over: Record<string, unknown> = {}) => ({ id: "u1", email: "ana@cppmi.test", username: "ana", passwordHash: hash, isActive: true, failedLoginCount: 0, lockedUntil: null, mustChangePassword: false, twoFactorEnabled: false, role: { homePath: "/me" }, ...over });

describe("sign in", () => {
  it("validates input and rate-limits by address", async () => {
    const { loginAction } = await import("@/lib/auth/actions");
    expect(await loginAction({}, fd({}))).toEqual({ error: "Enter your login and password." });
    limit.ok = false;
    expect((await loginAction({}, fd({ identifier: "ana", password: "x" }))).error).toMatch(/Too many sign-in attempts/);
  });

  it("gives the same answer for unknown users and wrong passwords, and locks after 5 failures", async () => {
    const { loginAction } = await import("@/lib/auth/actions");
    dbMock.user.findUnique.mockResolvedValueOnce(null);
    expect(await loginAction({}, fd({ identifier: "nobody", password: "x" }))).toEqual({ error: "Wrong login or password." });
    dbMock.user.findUnique.mockResolvedValueOnce(account());
    expect(await loginAction({}, fd({ identifier: "ana@cppmi.test", password: "wrong" }))).toEqual({ error: "Wrong login or password." });
    dbMock.user.findUnique.mockResolvedValueOnce(account({ failedLoginCount: 4 }));
    expect((await loginAction({}, fd({ identifier: "ana", password: "wrong" }))).error).toMatch(/locked for 15 minutes/);
    expect(audits.map((a) => a.action)).toEqual(["LOGIN_FAILED", "LOGIN_FAILED", "LOCKOUT"]);
    dbMock.user.findUnique.mockResolvedValueOnce(account({ lockedUntil: new Date(Date.now() + 60_000) }));
    expect((await loginAction({}, fd({ identifier: "ana", password: PASSWORD }))).error).toMatch(/locked .* 1 minute,/);
    dbMock.user.findUnique.mockResolvedValueOnce(account({ isActive: false }));
    expect(await loginAction({}, fd({ identifier: "ana", password: PASSWORD }))).toEqual({ error: "Wrong login or password." });
  });

  it("signs in by e-mail, username or employee number and sends people to the right place", async () => {
    const { loginAction } = await import("@/lib/auth/actions");
    dbMock.user.findFirst.mockResolvedValueOnce(account());
    await expect(loginAction({}, fd({ identifier: "202437", password: PASSWORD, next: "/me/leave" }))).rejects.toThrow("REDIRECT /me/leave");
    expect(sess.created[0]).toEqual(["u1", false, true]);
    dbMock.user.findUnique.mockResolvedValueOnce(account());
    await expect(loginAction({}, fd({ identifier: "ana", password: PASSWORD, next: "//evil.example" }))).rejects.toThrow("REDIRECT /me");
    dbMock.user.findUnique.mockResolvedValueOnce(account({ mustChangePassword: true }));
    await expect(loginAction({}, fd({ identifier: "ana", password: PASSWORD }))).rejects.toThrow("REDIRECT /change-password");
    dbMock.user.findUnique.mockResolvedValueOnce(account({ twoFactorEnabled: true }));
    await expect(loginAction({}, fd({ identifier: "ana", password: PASSWORD, remember: "on", next: "/me" }))).rejects.toThrow("REDIRECT /two-factor?next=%2Fme");
    expect(sess.created.at(-1)).toEqual(["u1", true, false]);
  });

  it("signs out with an audit entry", async () => {
    const { logoutAction } = await import("@/lib/auth/actions");
    sess.current = { id: "s1", user: { id: "u1" } };
    await expect(logoutAction()).rejects.toThrow("REDIRECT /login");
    expect(sess.destroyed).toBe(1);
    expect(audits.at(-1)?.action).toBe("LOGOUT");
  });
});

describe("passwords", () => {
  it("change: needs the current password, a new one, and the policy; revokes other sessions", async () => {
    const { changePasswordAction } = await import("@/lib/auth/actions");
    await expect(changePasswordAction({}, fd({}))).rejects.toThrow("REDIRECT /login");
    sess.current = { id: "s1", user: { id: "u1", homePath: "/me" } };
    expect((await changePasswordAction({}, fd({ current: "x", password: "a", confirm: "b" }))).errors).toContain("The new passwords don't match.");
    dbMock.user.findUniqueOrThrow.mockResolvedValue(account());
    expect(await changePasswordAction({}, fd({ current: "wrong", password: "Another-Pass-77!", confirm: "Another-Pass-77!" }))).toEqual({ error: "Your current password is wrong." });
    expect(await changePasswordAction({}, fd({ current: PASSWORD, password: PASSWORD, confirm: PASSWORD }))).toEqual({ error: "Choose a password you haven't just used." });
    expect((await changePasswordAction({}, fd({ current: PASSWORD, password: "short", confirm: "short" }))).errors?.length).toBeGreaterThan(0);
    await expect(changePasswordAction({}, fd({ current: PASSWORD, password: "Another-Pass-77!", confirm: "Another-Pass-77!" }))).rejects.toThrow("REDIRECT /me?passwordChanged=1");
    expect(sess.revoked).toEqual([["u1", "s1"]]);
  });

  it("forgot: same answer whether or not the account exists", async () => {
    const { forgotPasswordAction } = await import("@/lib/auth/actions");
    expect((await forgotPasswordAction({}, fd({}))).error).toBeTruthy();
    dbMock.user.findUnique.mockResolvedValueOnce(null);
    const a = await forgotPasswordAction({}, fd({ identifier: "nobody" }));
    dbMock.user.findUnique.mockResolvedValueOnce(account());
    const b = await forgotPasswordAction({}, fd({ identifier: "ana" }));
    expect(a).toEqual(b);
    expect(resets).toEqual([["u1", null]]);
    limit.ok = false;
    expect(await forgotPasswordAction({}, fd({ identifier: "ana" }))).toEqual(b);
    expect(resets).toHaveLength(1);
  });

  it("reset: one-time, unexpired token and the policy; signs out everywhere", async () => {
    const { resetPasswordAction } = await import("@/lib/auth/actions");
    expect(await resetPasswordAction({}, fd({ token: "t", password: "a", confirm: "b" }))).toEqual({ error: "The passwords don't match." });
    dbMock.passwordResetToken.findUnique.mockResolvedValueOnce({ id: "r1", userId: "u1", usedAt: new Date(), expiresAt: new Date(Date.now() + 1000), user: account() });
    expect((await resetPasswordAction({}, fd({ token: "t", password: "New-Pass-2026!", confirm: "New-Pass-2026!" }))).error).toMatch(/expired or was already used/);
    dbMock.passwordResetToken.findUnique.mockResolvedValueOnce({ id: "r1", userId: "u1", usedAt: null, expiresAt: new Date(Date.now() + 1000), user: account() });
    expect((await resetPasswordAction({}, fd({ token: "t", password: "weak", confirm: "weak" }))).errors?.length).toBeGreaterThan(0);
    dbMock.passwordResetToken.findUnique.mockResolvedValueOnce({ id: "r1", userId: "u1", usedAt: null, expiresAt: new Date(Date.now() + 1000), user: account() });
    await expect(resetPasswordAction({}, fd({ token: "t", password: "New-Pass-2026!", confirm: "New-Pass-2026!" }))).rejects.toThrow("REDIRECT /login?reset=1");
    expect(dbMock.session.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
  });
});

describe("two-factor", () => {
  it("verifies codes with a rate limit and an audit trail", async () => {
    const { verifyTwoFactorAction } = await import("@/lib/auth/actions");
    await expect(verifyTwoFactorAction({}, fd({ code: "1" }))).rejects.toThrow("REDIRECT /login");
    sess.current = { id: "s1", user: { id: "u1", homePath: "/me" } };
    limit.ok = false;
    expect((await verifyTwoFactorAction({}, fd({ code: "1" }))).error).toMatch(/Too many attempts/);
    limit.ok = true;
    dbMock.user.findUniqueOrThrow.mockResolvedValue(account({ twoFactorSecret: new Uint8Array([1]) }));
    totp.ok = false;
    expect((await verifyTwoFactorAction({}, fd({ code: "000000" }))).error).toMatch(/didn't work/);
    expect(audits.at(-1)?.action).toBe("TWO_FACTOR_FAILED");
    totp.ok = true;
    await expect(verifyTwoFactorAction({}, fd({ code: "123456", next: "/me/payslips" }))).rejects.toThrow("REDIRECT /me/payslips");
    expect(sess.passed).toEqual(["s1"]);
  });

  it("enrols: refuses to replace a working factor, then confirms the first code", async () => {
    const { confirmTwoFactorSetup, startTwoFactorSetup } = await import("@/lib/auth/actions");
    sess.current = { id: "s1", user: { id: "u1", email: "a@x", homePath: "/it", twoFactorEnabled: true } };
    await expect(startTwoFactorSetup()).rejects.toThrow("already on");
    sess.current.user.twoFactorEnabled = false;
    expect(await startTwoFactorSetup()).toEqual({ qr: "data:image/png;base64,x", secret: "S" });
    dbMock.user.findUniqueOrThrow.mockResolvedValue(account({ twoFactorSecret: new Uint8Array([1]) }));
    totp.ok = false;
    expect((await confirmTwoFactorSetup({}, fd({ code: "1" }))).error).toMatch(/didn't match/);
    totp.ok = true;
    await expect(confirmTwoFactorSetup({}, fd({ code: "123456" }))).rejects.toThrow("REDIRECT /it?twoFactor=1");
    expect(audits.at(-1)?.action).toBe("TWO_FACTOR_ENABLED");
  });
});
