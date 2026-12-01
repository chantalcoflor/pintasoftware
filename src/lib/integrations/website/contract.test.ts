import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { SIGNATURE_TOLERANCE_S, verifyWebsiteSignature } from "./contract";

const SECRET = "test-secret-for-fixtures-only";
const body = JSON.stringify({ id: "evt_1", event: "lead.created", data: { reference: "LD-TEST" } });
const sign = (t: number, raw = body, secret = SECRET) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}`;

describe("website webhook signature (X-CPPMI-Signature)", () => {
  const now = 1_800_000_000;

  it("accepts a fresh, correct signature", () => {
    expect(verifyWebsiteSignature(body, sign(now), SECRET, now)).toEqual({ ok: true });
  });

  it("rejects a missing, malformed, stale or wrong signature", () => {
    expect(verifyWebsiteSignature(body, null, SECRET, now)).toEqual({ ok: false, reason: "missing" });
    expect(verifyWebsiteSignature(body, "garbage", SECRET, now)).toEqual({ ok: false, reason: "malformed" });
    expect(verifyWebsiteSignature(body, sign(now - SIGNATURE_TOLERANCE_S - 1), SECRET, now)).toEqual({ ok: false, reason: "stale" });
    expect(verifyWebsiteSignature(body, sign(now, body, "other-secret"), SECRET, now)).toEqual({ ok: false, reason: "mismatch" });
  });

  it("rejects a body changed after signing (replayed signature, edited payload)", () => {
    expect(verifyWebsiteSignature(body.replace("LD-TEST", "LD-EVIL"), sign(now), SECRET, now)).toEqual({ ok: false, reason: "mismatch" });
  });
});
