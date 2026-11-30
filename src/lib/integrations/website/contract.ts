/**
 * The website's integration contract (coverallwebsite docs/crm-integration.md, API version
 * 2026-11-27), as pure functions: webhook signatures, the order status transition table and
 * the lead status mapping. Never change these to differ from the website.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const WEBSITE_API_VERSION = "2026-11-27";
export const SIGNATURE_TOLERANCE_S = 300;

/** X-CPPMI-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">. */
export function signWebsitePayload(rawBody: string, secret: string, t: number): string {
  const v1 = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

export type SignatureCheck = { ok: true } | { ok: false; reason: "missing" | "malformed" | "stale" | "mismatch" };

export function verifyWebsiteSignature(rawBody: string, header: string | null, secret: string, nowS = Math.floor(Date.now() / 1000)): SignatureCheck {
  if (!header) return { ok: false, reason: "missing" };
  const parts = Object.fromEntries(
    header.split(",").map((kv) => {
      const i = kv.indexOf("=");
      return i < 0 ? [kv.trim(), ""] : [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !parts.v1 || !/^[0-9a-f]+$/i.test(parts.v1)) return { ok: false, reason: "malformed" };
  if (Math.abs(nowS - t) > SIGNATURE_TOLERANCE_S) return { ok: false, reason: "stale" };
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest();
  const given = Buffer.from(parts.v1, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: "mismatch" };
  return { ok: true };
}

// ── Orders ──────────────────────────────────────────────────────────────────

export const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PAID",
  "CONFIRMED",
  "PROCESSING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "COMPLETED",
  "CANCELLED",
  "REFUNDED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** The website's table, verbatim. */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ["PAID", "CONFIRMED", "CANCELLED"],
  PAID: ["CONFIRMED", "PROCESSING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "CANCELLED", "REFUNDED"],
  CONFIRMED: ["PROCESSING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED"],
  PROCESSING: ["READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "CANCELLED"],
  READY_FOR_PICKUP: ["COMPLETED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["COMPLETED", "CONFIRMED"],
  COMPLETED: ["REFUNDED"],
  CANCELLED: [],
  REFUNDED: [],
};

/** Buttons to show: the table minus fulfillment rules (pick-up can't ship; delivery can't be picked up). */
export function allowedOrderTransitions(status: string, fulfillment: string): OrderStatus[] {
  const next = ORDER_TRANSITIONS[status as OrderStatus] ?? [];
  return next.filter((s) => !(fulfillment === "PICKUP" && s === "OUT_FOR_DELIVERY") && !(fulfillment === "DELIVERY" && s === "READY_FOR_PICKUP"));
}

/** Payment can be confirmed for bank transfer, GCash, COD and pay-on-pick-up orders that aren't paid yet. */
export function canConfirmPayment(o: { paymentStatus: string; status: string }) {
  return ["UNPAID", "AWAITING_VERIFICATION"].includes(o.paymentStatus) && !["CANCELLED", "REFUNDED"].includes(o.status);
}

/** A delivery fee can be set only on unpaid delivery orders whose fee is still unknown (quoted zones). */
export function canSetDeliveryFee(o: { fulfillment: string; paymentStatus: string; deliveryFeeCentavos: number | null }) {
  return o.fulfillment === "DELIVERY" && o.paymentStatus !== "PAID" && o.deliveryFeeCentavos === null;
}

// ── Leads ───────────────────────────────────────────────────────────────────

/** Pinta's richer pipeline → the website's four statuses. */
export function leadStatusToWebsite(status: string): "NEW" | "CONTACTED" | "WON" | "LOST" {
  if (status === "WON" || status === "LOST" || status === "NEW") return status;
  return "CONTACTED"; // CONTACTED, QUALIFIED, QUOTED
}

export const LEAD_PREFIX: Record<string, string> = { SITE_INSPECTION: "INS", QUOTATION: "QUO", DEALER_APPLICATION: "AGT", CONTACT: "MSG" };

export const LEAD_EVENT_TYPE: Record<string, "SITE_INSPECTION" | "QUOTATION" | "DEALER_APPLICATION" | "CONTACT"> = {
  "lead.inspection_requested": "SITE_INSPECTION",
  "lead.quote_requested": "QUOTATION",
  "lead.dealer_applied": "DEALER_APPLICATION",
  "lead.contact_received": "CONTACT",
};

export const ORDER_EVENTS = ["order.created", "order.paid", "order.payment_proof_uploaded"] as const;

// ── Payload types (subset Pinta uses) ───────────────────────────────────────

export interface WebsiteUpload {
  id: string;
  kind: string;
  mimeType?: string;
  originalName?: string;
  downloadUrl?: string;
}

export interface WebsiteLead {
  id: string;
  reference: string;
  type: "SITE_INSPECTION" | "QUOTATION" | "DEALER_APPLICATION" | "CONTACT";
  status: "NEW" | "CONTACTED" | "WON" | "LOST";
  createdAt: string;
  updatedAt: string;
  contact: { name: string; company?: string | null; email?: string | null; phone?: string | null };
  message?: string | null;
  adminNotes?: string | null;
  inspection?: { projectAddress?: string | null; projectType?: string | null; approxAreaSqm?: number | null; preferredDate?: string | null } | null;
  quoteItems?: Array<{ productId: string | null; productName: string; colorName?: string | null; unit?: string | null; quantity: number; note?: string | null }>;
  dealerApplication?: Record<string, unknown> | null;
  uploads?: WebsiteUpload[];
}

export interface WebsiteOrderPayload {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  fulfillment: string;
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
  customer: { name: string; company?: string | null; email?: string | null; phone?: string | null; type?: string | null; tin?: string | null };
  delivery?: { province?: { code: string; name: string } | null; city?: { name: string } | null; street?: string | null } | null;
  items: Array<{ productCode: string; productName: string; variantKind: string; colorName?: string | null; unit: string; quantity: number; unitPriceCentavos: number; lineTotalCentavos: number }>;
  amounts: { subtotalCentavos: number; deliveryFeeCentavos: number | null; discountCentavos: number; vatMode: "INCLUSIVE" | "EXCLUSIVE"; vatRateBps: number; vatCentavos: number; totalCentavos: number };
  payment?: { methodUsed?: string | null; reference?: string | null } | null;
  notes?: { customer?: string | null; admin?: string | null } | null;
  uploads?: WebsiteUpload[];
}

export interface WebsiteEvent {
  id: string;
  event: string;
  apiVersion: string;
  occurredAt: string;
  data: { order?: WebsiteOrderPayload; lead?: WebsiteLead };
}
