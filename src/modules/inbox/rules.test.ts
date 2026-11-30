import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  ORDER_TRANSITIONS,
  allowedOrderTransitions,
  canConfirmPayment,
  canSetDeliveryFee,
  leadStatusToWebsite,
  signWebsitePayload,
  verifyWebsiteSignature,
} from "@/lib/integrations/website/contract";

import {
  addOfficeMinutes,
  emailThreadId,
  fillCanned,
  isOfficeHours,
  isWebsiteNotification,
  messagingWindow,
  normalizePhPhone,
  pintaLeadReference,
  stripQuotedReply,
  verifyMetaSignature,
  verifyViberSignature,
  windowLabel,
} from "./rules";

const SECRET = "test-secret-not-real";
const BODY = JSON.stringify({ id: "evt_1", event: "lead.quote_requested", data: {} });

describe("website webhook signature", () => {
  const now = 1_795_700_000;
  it("accepts a valid signature", () => {
    expect(verifyWebsiteSignature(BODY, signWebsitePayload(BODY, SECRET, now), SECRET, now)).toEqual({ ok: true });
  });
  it("rejects a tampered body", () => {
    expect(verifyWebsiteSignature(BODY.replace("quote", "evil"), signWebsitePayload(BODY, SECRET, now), SECRET, now)).toEqual({ ok: false, reason: "mismatch" });
  });
  it("rejects the wrong secret", () => {
    expect(verifyWebsiteSignature(BODY, signWebsitePayload(BODY, "other", now), SECRET, now).ok).toBe(false);
  });
  it("rejects stale and future timestamps beyond 300 s", () => {
    const h = signWebsitePayload(BODY, SECRET, now - 301);
    expect(verifyWebsiteSignature(BODY, h, SECRET, now)).toEqual({ ok: false, reason: "stale" });
    expect(verifyWebsiteSignature(BODY, signWebsitePayload(BODY, SECRET, now + 301), SECRET, now)).toEqual({ ok: false, reason: "stale" });
    expect(verifyWebsiteSignature(BODY, signWebsitePayload(BODY, SECRET, now - 299), SECRET, now).ok).toBe(true);
  });
  it("rejects missing and malformed headers", () => {
    expect(verifyWebsiteSignature(BODY, null, SECRET, now)).toEqual({ ok: false, reason: "missing" });
    expect(verifyWebsiteSignature(BODY, "t=abc,v1=zz", SECRET, now)).toEqual({ ok: false, reason: "malformed" });
    expect(verifyWebsiteSignature(BODY, `t=${now},v1=abcd`, SECRET, now)).toEqual({ ok: false, reason: "mismatch" });
  });
});

describe("order transition table mirrors the website", () => {
  it("matches docs/crm-integration.md", () => {
    expect(ORDER_TRANSITIONS).toEqual({
      PENDING_PAYMENT: ["PAID", "CONFIRMED", "CANCELLED"],
      PAID: ["CONFIRMED", "PROCESSING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "CANCELLED", "REFUNDED"],
      CONFIRMED: ["PROCESSING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED"],
      PROCESSING: ["READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "CANCELLED"],
      READY_FOR_PICKUP: ["COMPLETED", "CANCELLED"],
      OUT_FOR_DELIVERY: ["COMPLETED", "CONFIRMED"],
      COMPLETED: ["REFUNDED"],
      CANCELLED: [],
      REFUNDED: [],
    });
  });
  it("pick-up can't ship, delivery can't be picked up", () => {
    expect(allowedOrderTransitions("PAID", "PICKUP")).not.toContain("OUT_FOR_DELIVERY");
    expect(allowedOrderTransitions("PAID", "PICKUP")).toContain("READY_FOR_PICKUP");
    expect(allowedOrderTransitions("CONFIRMED", "DELIVERY")).not.toContain("READY_FOR_PICKUP");
    expect(allowedOrderTransitions("CANCELLED", "DELIVERY")).toEqual([]);
    expect(allowedOrderTransitions("NOT_A_STATUS", "DELIVERY")).toEqual([]);
  });
  it("payment confirmation and delivery fee rules", () => {
    expect(canConfirmPayment({ paymentStatus: "AWAITING_VERIFICATION", status: "PENDING_PAYMENT" })).toBe(true);
    expect(canConfirmPayment({ paymentStatus: "PAID", status: "PAID" })).toBe(false);
    expect(canConfirmPayment({ paymentStatus: "UNPAID", status: "CANCELLED" })).toBe(false);
    expect(canSetDeliveryFee({ fulfillment: "DELIVERY", paymentStatus: "UNPAID", deliveryFeeCentavos: null })).toBe(true);
    expect(canSetDeliveryFee({ fulfillment: "PICKUP", paymentStatus: "UNPAID", deliveryFeeCentavos: null })).toBe(false);
    expect(canSetDeliveryFee({ fulfillment: "DELIVERY", paymentStatus: "UNPAID", deliveryFeeCentavos: 50_000 })).toBe(false);
  });
});

describe("lead status mapping to the website", () => {
  it.each([
    ["NEW", "NEW"],
    ["CONTACTED", "CONTACTED"],
    ["QUALIFIED", "CONTACTED"],
    ["QUOTED", "CONTACTED"],
    ["WON", "WON"],
    ["LOST", "LOST"],
  ])("%s → %s", (pinta, site) => expect(leadStatusToWebsite(pinta)).toBe(site));
});

describe("WhatsApp 24-hour window", () => {
  const now = new Date("2026-12-01T10:00:00Z");
  it("open within 24 h, closed after", () => {
    expect(messagingWindow(new Date("2026-11-30T13:00:00Z"), now)).toMatchObject({ open: true, msLeft: 3 * 3600_000 });
    expect(messagingWindow(new Date("2026-11-30T09:59:59Z"), now).open).toBe(false);
    expect(messagingWindow(new Date("2026-11-30T10:00:00Z"), now).open).toBe(false);
    expect(messagingWindow(null, now).open).toBe(false);
  });
  it("countdown chip", () => {
    expect(windowLabel(3 * 3600_000 + 5)).toBe("Window closes in 3 h");
    expect(windowLabel(45 * 60_000)).toBe("Window closes in 45 min");
    expect(windowLabel(0)).toMatch(/templates only/);
  });
});

describe("phones", () => {
  it.each([
    ["0917 123 4567", "+639171234567"],
    ["+63 917-123-4567", "+639171234567"],
    ["639171234567", "+639171234567"],
    ["9171234567", "+639171234567"],
    ["(02) 8664-8860", "+63286648860"],
    ["046 412 3456", "+63464123456"],
    ["12345", null],
    ["", null],
  ])("%s → %s", (raw, e164) => expect(normalizePhPhone(raw)).toBe(e164));
});

describe("office hours and first-response SLA", () => {
  const H = { days: [1, 2, 3, 4, 5, 6], start: "07:00", end: "16:00" };
  it("office hours in Manila", () => {
    expect(isOfficeHours(new Date("2026-12-01T01:00:00Z"), H)).toBe(true); // Tue 09:00
    expect(isOfficeHours(new Date("2026-12-01T09:00:00Z"), H)).toBe(false); // Tue 17:00
    expect(isOfficeHours(new Date("2026-11-29T02:00:00Z"), H)).toBe(false); // Sunday
    expect(isOfficeHours(new Date("2026-12-01T01:00:00Z"), H, new Set(["2026-12-01"]))).toBe(false);
  });
  it("1 business hour from inside, from after hours, over a Sunday", () => {
    expect(addOfficeMinutes(new Date("2026-12-01T01:00:00Z"), 60, H).toISOString()).toBe("2026-12-01T02:00:00.000Z");
    // Tue 15:30 Manila + 60 → Wed 07:30
    expect(addOfficeMinutes(new Date("2026-12-01T07:30:00Z"), 60, H).toISOString()).toBe("2026-12-01T23:30:00.000Z");
    // Sat 18:00 Manila → Mon 08:00
    expect(addOfficeMinutes(new Date("2026-12-05T10:00:00Z"), 60, H).toISOString()).toBe("2026-12-07T00:00:00.000Z");
    // Holiday Monday skipped
    expect(addOfficeMinutes(new Date("2026-12-05T10:00:00Z"), 60, H, new Set(["2026-12-07"])).toISOString()).toBe("2026-12-08T00:00:00.000Z");
  });
});

describe("channel signatures", () => {
  it("Meta X-Hub-Signature-256", () => {
    const sig = `sha256=${createHmac("sha256", "app-secret").update(BODY).digest("hex")}`;
    expect(verifyMetaSignature(BODY, sig, "app-secret")).toBe(true);
    expect(verifyMetaSignature(`${BODY} `, sig, "app-secret")).toBe(false);
    expect(verifyMetaSignature(BODY, null, "app-secret")).toBe(false);
  });
  it("Viber X-Viber-Content-Signature", () => {
    const sig = createHmac("sha256", "bot-token").update(BODY).digest("hex");
    expect(verifyViberSignature(BODY, sig, "bot-token")).toBe(true);
    expect(verifyViberSignature(BODY, sig, "other")).toBe(false);
  });
});

describe("email", () => {
  it("strips quoted replies", () => {
    expect(stripQuotedReply("Yes, Tuesday works.\n\nOn Mon, Dec 1, 2026 at 9:00 AM CPPMI <x@y.com> wrote:\n> When can we visit?")).toBe("Yes, Tuesday works.");
    expect(stripQuotedReply("Thanks!\r\n> quoted\r\n> more")).toBe("Thanks!");
  });
  it("threads by References, In-Reply-To, Message-ID", () => {
    expect(emailThreadId({ messageId: "<c@x>", inReplyTo: "<b@x>", references: "<a@x> <b@x>" })).toBe("a@x");
    expect(emailThreadId({ messageId: "<c@x>", inReplyTo: "<b@x>" })).toBe("b@x");
    expect(emailThreadId({ messageId: "<c@x>" })).toBe("c@x");
  });
  it("ignores the website's own notifications", () => {
    expect(isWebsiteNotification("COVERALL <no-reply@coverall.ph>", "Thanks")).toBe(true);
    expect(isWebsiteNotification("juan@example.com", "Order CPPMI-20261127-0001 received")).toBe(true);
    expect(isWebsiteNotification("juan@example.com", "Roof leak")).toBe(false);
  });
});

it("canned replies and lead references", () => {
  expect(fillCanned("Hi {{firstName}}, re {{ reference }} {{unknown}}", { firstName: "Maria", reference: "QUO-1" })).toBe("Hi Maria, re QUO-1 {{unknown}}");
  expect(pintaLeadReference("2026-12-01", 7)).toBe("LD-20261201-0007");
});
