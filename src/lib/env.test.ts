import { describe, expect, it } from "vitest";

import { parseServerEnv } from "./env";

const base = {
  DATABASE_URL: "postgres://x",
  AUTH_SECRET: "0123456789abcdef0123",
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
};

describe("env", () => {
  it("accepts the minimum", () => {
    const e = parseServerEnv(base);
    expect(e.WHATSAPP_TOKEN).toBeUndefined();
    expect(e.APP_URL).toBe("http://localhost:3000");
  });
  it("treats blank integration vars as unset", () => {
    expect(parseServerEnv({ ...base, VIBER_BOT_TOKEN: "  " }).VIBER_BOT_TOKEN).toBeUndefined();
  });
  it("rejects a short encryption key", () => {
    expect(() => parseServerEnv({ ...base, DATA_ENCRYPTION_KEY: "abc" })).toThrow(/32 bytes/);
  });
});
