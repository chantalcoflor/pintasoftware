import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { decryptField, encryptField, maskValue, safeEqual, sha256 } from "./crypto";

const KEY = randomBytes(32).toString("base64");

describe("field encryption", () => {
  it("round-trips", () => {
    const enc = encryptField("34-1234567-8", KEY);
    expect(Buffer.from(enc).toString("utf8")).not.toContain("1234567");
    expect(decryptField(enc, KEY)).toBe("34-1234567-8");
  });
  it("uses a fresh IV each time", () => {
    expect(Buffer.from(encryptField("x", KEY))).not.toEqual(Buffer.from(encryptField("x", KEY)));
  });
  it("detects tampering", () => {
    const enc = encryptField("secret", KEY);
    enc[enc.length - 1] = (enc[enc.length - 1] ?? 0) ^ 1;
    expect(() => decryptField(enc, KEY)).toThrow();
  });
  it("rejects the wrong key", () => {
    const enc = encryptField("secret", KEY);
    expect(() => decryptField(enc, randomBytes(32).toString("base64"))).toThrow();
  });
});

describe("helpers", () => {
  it("masks", () => {
    expect(maskValue("123456789012")).toBe("••••••••9012");
    expect(maskValue(null)).toBe("—");
  });
  it("hashes and compares", () => {
    expect(sha256("a")).toHaveLength(64);
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
  });
});

describe("key rotation", () => {
  const oldKey = Buffer.alloc(32, 1).toString("base64");
  const newKey = Buffer.alloc(32, 2).toString("base64");

  it("re-encrypts under the new key and the old key no longer opens it", async () => {
    const { decryptField, encryptField, reencryptField } = await import("./crypto");
    const stored = encryptField("123-456-789-000", oldKey);
    const rotated = reencryptField(stored, oldKey, newKey);
    expect(decryptField(rotated, newKey)).toBe("123-456-789-000");
    expect(() => decryptField(rotated, oldKey)).toThrow();
  });

  it("refuses data that the old key can't open", async () => {
    const { encryptField, reencryptField } = await import("./crypto");
    expect(() => reencryptField(encryptField("x", newKey), oldKey, newKey)).toThrow();
  });
});
