import "server-only";

import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { WebsiteApiError, enqueueWebsiteRequest, isWebsiteApiConfigured, websiteFetch } from "@/lib/integrations/website/client";
import {
  LEAD_EVENT_TYPE,
  allowedOrderTransitions,
  canConfirmPayment,
  canSetDeliveryFee,
  leadStatusToWebsite,
  type WebsiteEvent,
  type WebsiteLead,
  type WebsiteOrderPayload,
} from "@/lib/integrations/website/contract";
import { notify, usersWithRoles } from "@/lib/notify";
import { websiteOrderPaid } from "@/modules/accounting/journal";
import { postEntry } from "@/modules/accounting/service";
import { ingestInbound, upsertCustomer } from "@/modules/inbox/service";

export class CrmError extends Error {}

// ── Webhook inbox ───────────────────────────────────────────────────────────

/** Store a verified webhook (idempotent on its delivery id). Returns false for a duplicate. */
export async function storeWebhook(provider: string, eventId: string, eventType: string | null, payload: unknown) {
  try {
    await db.webhookInbox.create({ data: { provider, eventId, eventType, payload: payload as object } });
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return false;
    throw e;
  }
}

/** Process stored website events that haven't been processed yet (after the 200 response, and by cron). */
export async function processPendingWebsiteEvents(limit = 25) {
  const rows = await db.webhookInbox.findMany({ where: { provider: "website", processedAt: null, attempts: { lt: 5 } }, orderBy: { receivedAt: "asc" }, take: limit });
  let ok = 0;
  for (const row of rows) {
    try {
      await handleWebsiteEvent(row.payload as unknown as WebsiteEvent);
      await db.webhookInbox.update({ where: { id: row.id }, data: { processedAt: new Date(), attempts: { increment: 1 }, error: null } });
      ok++;
    } catch (e) {
      await db.webhookInbox.update({ where: { id: row.id }, data: { attempts: { increment: 1 }, error: e instanceof Error ? e.message.slice(0, 500) : String(e) } });
    }
  }
  return { processed: ok, failed: rows.length - ok };
}

export async function handleWebsiteEvent(evt: WebsiteEvent) {
  if (LEAD_EVENT_TYPE[evt.event] && evt.data.lead) return upsertWebsiteLead(evt.data.lead, { fromWebhook: true });
  if (evt.event.startsWith("order.") && evt.data.order) return upsertWebsiteOrder(evt.data.order, evt.event);
  throw new CrmError(`Unknown website event ${evt.event}`);
}

// ── Leads ───────────────────────────────────────────────────────────────────

export async function upsertWebsiteLead(l: WebsiteLead, opts: { fromWebhook: boolean }) {
  const existing = await db.lead.findUnique({ where: { websiteReference: l.reference } });
  // Out-of-order safety: never overwrite with an older snapshot
  if (existing?.websiteUpdatedAt && new Date(l.updatedAt) < existing.websiteUpdatedAt) return existing;
  const customer = await upsertCustomer({ name: l.contact.name, company: l.contact.company, email: l.contact.email, phone: l.contact.phone, address: l.inspection?.projectAddress ?? null });
  const quoteSummary = l.quoteItems?.length ? `\n\nItems:\n${l.quoteItems.map((q) => `- ${q.quantity} ${q.unit ?? ""} ${q.productName}${q.colorName ? ` (${q.colorName})` : ""}${q.note ? `: ${q.note}` : ""}`).join("\n")}` : "";
  const data = {
    type: l.type,
    source: "WEBSITE" as const,
    customerId: customer.id,
    name: l.contact.name,
    company: l.contact.company ?? null,
    email: l.contact.email ?? null,
    phone: l.contact.phone ?? null,
    message: `${l.message ?? ""}${quoteSummary}`.trim() || null,
    projectAddress: l.inspection?.projectAddress ?? null,
    approxAreaSqm: l.inspection?.approxAreaSqm ?? null,
    preferredDate: l.inspection?.preferredDate ? new Date(`${l.inspection.preferredDate}T00:00:00Z`) : null,
    raw: l as unknown as object,
    websiteUpdatedAt: new Date(l.updatedAt),
  };
  if (existing) {
    // Pinta's richer status wins unless the website moved it (e.g. a status set elsewhere)
    return db.lead.update({ where: { id: existing.id }, data });
  }
  const lead = await db.lead.create({ data: { ...data, websiteReference: l.reference, reference: l.reference, status: l.status === "NEW" ? "NEW" : l.status } });
  // Inquiry → inbox conversation with the message and uploads
  const body = [
    l.message,
    l.inspection ? `Project: ${[l.inspection.projectType, l.inspection.projectAddress, l.inspection.approxAreaSqm ? `${l.inspection.approxAreaSqm} m²` : null, l.inspection.preferredDate ? `preferred ${l.inspection.preferredDate}` : null].filter(Boolean).join(" · ")}` : null,
    quoteSummary.trim() || null,
    l.dealerApplication ? `Agent application: ${Object.entries(l.dealerApplication).filter(([, v]) => v).map(([k, v]) => `${k}: ${String(v)}`).join("; ")}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
  await ingestInbound({
    channel: "WEBSITE_FORM",
    externalThreadId: l.reference,
    externalId: `lead:${l.id}`,
    customer: { name: l.contact.name, email: l.contact.email, phone: l.contact.phone, company: l.contact.company },
    subject: `${l.reference} · ${l.type.replace(/_/g, " ").toLowerCase()}`,
    body,
    attachments: (l.uploads ?? []).map((u) => ({ name: u.originalName ?? u.kind, mimeType: u.mimeType, websiteUploadId: u.id })),
    at: new Date(l.createdAt),
    leadId: lead.id,
    leadType: l.type,
  });
  await (await import("@/modules/automations/engine")).fireAndForget("lead.created", lead.id);
  // A site inspection request also creates a tentative inspection on the calendar
  if (l.type === "SITE_INSPECTION") {
    const y = toManilaYmd().slice(0, 4);
    const n = await db.siteInspection.count({ where: { number: { startsWith: `INS-${y}-` } } });
    const insp = await db.siteInspection.create({
      data: {
        number: `INS-${y}-${String(n + 1).padStart(4, "0")}`,
        leadId: lead.id,
        customerId: customer.id,
        address: l.inspection?.projectAddress ?? "[CONFIRM address with the customer]",
        scheduledAt: l.inspection?.preferredDate ? new Date(`${l.inspection.preferredDate}T01:00:00Z`) : null,
        status: "TENTATIVE",
      },
    });
    if (insp.scheduledAt) {
      await db.calendarEvent.create({
        data: {
          title: `Inspection (tentative): ${customer.name}`,
          description: `${l.reference} · ${insp.address}`,
          start: insp.scheduledAt,
          end: new Date(insp.scheduledAt.getTime() + 2 * 3600_000),
          type: "INSPECTION",
          tentative: true,
          visibility: "ROLES",
          roleKeys: ["ENGINEERING", "ADMIN"],
          location: insp.address,
          sourceType: "SiteInspection",
          sourceId: insp.id,
        },
      });
    }
  }
  if (opts.fromWebhook) await audit({ action: "CREATE", entity: "Lead", entityId: lead.id, after: { reference: l.reference, type: l.type, via: "website webhook" } });
  return lead;
}

/** Change a lead's pipeline status; the website hears the mapped status through the outbox. */
export async function setLeadStatus(leadId: string, status: "NEW" | "CONTACTED" | "QUALIFIED" | "QUOTED" | "WON" | "LOST", input: { lostReason?: string | null; notes?: string | null; valueCentavos?: number | null }, actorId: string) {
  const before = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
  if (status === "LOST" && !input.lostReason?.trim()) throw new CrmError("Say why the lead was lost.");
  const after = await db.lead.update({
    where: { id: leadId },
    data: { status, lostReason: status === "LOST" ? input.lostReason!.trim() : null, ...(input.valueCentavos !== undefined ? { valueCentavos: input.valueCentavos } : {}) },
  });
  await audit({ actorId, action: "UPDATE", entity: "Lead", entityId: leadId, before: { status: before.status }, after: { status, lostReason: after.lostReason } });
  if (before.websiteReference && leadStatusToWebsite(before.status) !== leadStatusToWebsite(status)) {
    await enqueueWebsiteRequest(
      { method: "PATCH", path: `/leads/${encodeURIComponent(before.websiteReference)}`, body: { status: leadStatusToWebsite(status), ...(input.notes || after.lostReason ? { adminNotes: input.notes ?? `Lost: ${after.lostReason}` } : {}) } },
      { type: "Lead", id: leadId },
    ).catch(() => undefined);
  }
  return after;
}

// ── Orders ──────────────────────────────────────────────────────────────────

export async function upsertWebsiteOrder(o: WebsiteOrderPayload, event?: string) {
  const existing = await db.websiteOrder.findUnique({ where: { orderNumber: o.orderNumber } });
  const stale = existing && new Date(o.updatedAt) < existing.websiteUpdatedAt;
  const customer = await upsertCustomer({ name: o.customer.name, company: o.customer.company, email: o.customer.email, phone: o.customer.phone, type: o.customer.type, tin: o.customer.tin, provinceCode: o.delivery?.province?.code ?? null });
  const data = {
    customerId: customer.id,
    status: o.status,
    paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod,
    fulfillment: o.fulfillment,
    subtotalCentavos: o.amounts.subtotalCentavos,
    deliveryFeeCentavos: o.amounts.deliveryFeeCentavos,
    discountCentavos: o.amounts.discountCentavos,
    vatMode: o.amounts.vatMode,
    vatRateBps: o.amounts.vatRateBps,
    vatCentavos: o.amounts.vatCentavos,
    totalCentavos: o.amounts.totalCentavos,
    placedAt: new Date(o.createdAt),
    paidAt: o.paidAt ? new Date(o.paidAt) : null,
    websiteUpdatedAt: new Date(o.updatedAt),
    snapshot: o as unknown as object,
    lastSyncedAt: new Date(),
  };
  const row = stale ? existing : existing ? await db.websiteOrder.update({ where: { id: existing.id }, data }) : await db.websiteOrder.create({ data: { ...data, orderNumber: o.orderNumber } });
  if (!existing) {
    const team = await usersWithRoles(["ENGINEERING", "ADMIN"]);
    await notify(team, { title: `New website order ${o.orderNumber}`, body: `${o.customer.name} · ${(o.amounts.totalCentavos / 100).toLocaleString("en-PH", { style: "currency", currency: "PHP" })}`, href: `/engineering/orders/${o.orderNumber}`, kind: "ORDER" }).catch(() => 0);
  }
  if (event === "order.payment_proof_uploaded") {
    const open = await db.activity.findFirst({ where: { entity: "WebsiteOrder", entityId: row.id, title: { startsWith: "Verify bank transfer" }, doneAt: null } });
    if (!open) {
      const proof = o.uploads?.find((u) => u.kind === "PROOF_OF_PAYMENT");
      await db.activity.create({
        data: {
          type: "TASK",
          entity: "WebsiteOrder",
          entityId: row.id,
          title: `Verify bank transfer: ${o.orderNumber}`,
          body: `${o.customer.name} uploaded a payment proof for ${(o.amounts.totalCentavos / 100).toLocaleString("en-PH", { style: "currency", currency: "PHP" })}.${proof ? ` Proof: /api/website/uploads/${proof.id}` : ""} Confirm it on the order page.`,
          roleKey: "ADMIN",
          dueAt: new Date(Date.now() + 24 * 3600_000),
        },
      });
      await notify(await usersWithRoles(["ADMIN"]), { title: `Payment proof to verify: ${o.orderNumber}`, href: `/engineering/orders/${o.orderNumber}`, kind: "ORDER" }).catch(() => 0);
    }
  }
  if (o.paymentStatus === "PAID") await postOrderPaid(row.id);
  return row;
}

/** Post the paid order to the ledger once, with the website's own VAT figure. */
export async function postOrderPaid(orderId: string) {
  const o = await db.websiteOrder.findUniqueOrThrow({ where: { id: orderId } });
  if (o.journalPostedAt || o.paymentStatus !== "PAID") return;
  const day = toManilaYmd(o.paidAt ?? new Date());
  const via = o.paymentMethod === "PAYMONGO" ? "PAYMONGO" : o.paymentMethod === "COD" || o.paymentMethod === "PAY_ON_PICKUP" ? "CASH" : "BANK";
  await db.$transaction(
    async (tx) => {
      await postEntry({ date: day, memo: `Website order ${o.orderNumber} paid`, source: "SALES", sourceId: o.id, lines: websiteOrderPaid({ total: o.totalCentavos, vat: o.vatCentavos, shipping: o.deliveryFeeCentavos ?? 0, via }) }, null, tx);
      await tx.websiteOrder.update({ where: { id: o.id }, data: { journalPostedAt: new Date() } });
      // The "verify transfer" task is done once the order is paid
      await tx.activity.updateMany({ where: { entity: "WebsiteOrder", entityId: o.id, doneAt: null, title: { startsWith: "Verify bank transfer" } }, data: { doneAt: new Date() } });
    },
    { timeout: 30_000 },
  );
}

export type OrderAction =
  | { kind: "status"; status: string; note?: string; notifyCustomer?: boolean }
  | { kind: "confirmPayment"; note?: string }
  | { kind: "deliveryFee"; centavos: number }
  | { kind: "note"; adminNotes: string };

/** Order actions go to the website directly (so its 409/422 message shows), and the result is stored. */
export async function orderAction(orderNumber: string, action: OrderAction, actorId: string) {
  const o = await db.websiteOrder.findUniqueOrThrow({ where: { orderNumber } });
  let body: Record<string, unknown>;
  if (action.kind === "status") {
    if (!allowedOrderTransitions(o.status, o.fulfillment).includes(action.status as never)) throw new CrmError(`Can't move ${o.status} to ${action.status}.`);
    body = { status: action.status, notifyCustomer: action.notifyCustomer ?? true, ...(action.note ? { note: action.note } : {}) };
  } else if (action.kind === "confirmPayment") {
    if (!canConfirmPayment(o)) throw new CrmError("This order's payment can't be confirmed.");
    body = { paymentStatus: "PAID", ...(action.note ? { note: action.note } : {}) };
  } else if (action.kind === "deliveryFee") {
    if (!canSetDeliveryFee(o)) throw new CrmError("A delivery fee can only be set on unpaid delivery orders still waiting for a quote.");
    body = { deliveryFeeCentavos: action.centavos };
  } else body = { adminNotes: action.adminNotes };
  if (!isWebsiteApiConfigured()) throw new CrmError("The website API isn't connected yet. Ask IT to add WEBSITE_API_BASE and WEBSITE_API_KEY.");
  let updated: WebsiteOrderPayload;
  try {
    updated = await websiteFetch<WebsiteOrderPayload>({ method: "PATCH", path: `/orders/${encodeURIComponent(orderNumber)}`, body });
  } catch (e) {
    if (e instanceof WebsiteApiError) throw new CrmError(e.status === 0 ? e.message : `Website: ${e.message}`);
    throw e;
  }
  await upsertWebsiteOrder(updated);
  await audit({ actorId, action: "UPDATE", entity: "WebsiteOrder", entityId: o.id, before: { status: o.status, paymentStatus: o.paymentStatus }, after: { request: body, status: updated.status, paymentStatus: updated.paymentStatus } });
}

// ── Reconciliation ──────────────────────────────────────────────────────────

async function syncList<T extends { updatedAt: string }>(name: string, path: string, apply: (item: T) => Promise<unknown>) {
  const cursor = await db.syncCursor.findUnique({ where: { name } });
  const since = cursor?.lastSyncedAt ?? new Date(Date.now() - 30 * 86_400_000);
  const started = new Date();
  let next: string | null = null;
  let count = 0;
  try {
    do {
      const q = new URLSearchParams({ updatedSince: since.toISOString(), limit: "100", ...(next ? { cursor: next } : {}) });
      const page: { data: T[]; nextCursor: string | null } = await websiteFetch({ method: "GET", path: `${path}?${q}` });
      for (const item of page.data) {
        await apply(item);
        count++;
      }
      next = page.nextCursor;
    } while (next);
    await db.syncCursor.upsert({ where: { name }, create: { name, lastSyncedAt: started }, update: { lastSyncedAt: started, lastError: null } });
  } catch (e) {
    await db.syncCursor.upsert({ where: { name }, create: { name, lastSyncedAt: since, lastError: String(e).slice(0, 300) }, update: { lastError: String(e).slice(0, 300) } });
    throw e;
  }
  return count;
}

/** Every 15 minutes: catch any webhook the website couldn't deliver. */
export async function reconcileWebsite() {
  if (!isWebsiteApiConfigured()) return { skipped: true };
  const leads = await syncList<WebsiteLead>("website.leads", "/leads", (l) => upsertWebsiteLead(l, { fromWebhook: false }));
  const orders = await syncList<WebsiteOrderPayload>("website.orders", "/orders", (o) => upsertWebsiteOrder(o));
  return { leads, orders };
}

interface WebsiteProduct {
  id: string;
  slug: string;
  code?: string | null;
  name: string;
  category?: string | null;
  unit: string;
  coverageSqmPerUnit?: number | null;
  isActive: boolean;
  isAvailable: boolean;
  isQuoteOnly?: boolean;
  colors?: Array<{ name: string; hex: string; priceCentavos?: number | null }>;
  variants: Array<{ id: string; sku: string; kind: string; name?: string; unit?: string | null; priceCentavos: number | null; dealerPriceCentavos?: number | null; isAvailable: boolean }>;
}

/** Nightly: products, variants and colors for quotations and inventory (prices stay on the website). */
export async function syncCatalog() {
  if (!isWebsiteApiConfigured()) return { skipped: true };
  const res = await websiteFetch<{ data: WebsiteProduct[] } | WebsiteProduct[]>({ method: "GET", path: "/products" });
  const products = Array.isArray(res) ? res : res.data;
  for (const p of products) {
    const prod = await db.product.upsert({
      where: { websiteId: p.id },
      create: { websiteId: p.id, slug: p.slug, code: p.code ?? null, name: p.name, category: p.category ?? null, unit: p.unit, coverageSqmPerUnit: p.coverageSqmPerUnit ?? null, isActive: p.isActive, isAvailable: p.isAvailable, isQuoteOnly: p.isQuoteOnly ?? false, colors: p.colors ?? [] },
      update: { slug: p.slug, code: p.code ?? null, name: p.name, category: p.category ?? null, unit: p.unit, coverageSqmPerUnit: p.coverageSqmPerUnit ?? null, isActive: p.isActive, isAvailable: p.isAvailable, isQuoteOnly: p.isQuoteOnly ?? false, colors: p.colors ?? [], lastSyncedAt: new Date() },
    });
    for (const v of p.variants) {
      await db.productVariant.upsert({
        where: { websiteId: v.id },
        create: { websiteId: v.id, productId: prod.id, sku: v.sku, kind: v.kind, name: v.name ?? `${p.name} ${v.kind.toLowerCase()}`, unit: v.unit ?? p.unit, priceCentavos: v.priceCentavos, dealerPriceCentavos: v.dealerPriceCentavos ?? null, isAvailable: v.isAvailable },
        update: { sku: v.sku, kind: v.kind, name: v.name ?? `${p.name} ${v.kind.toLowerCase()}`, unit: v.unit ?? p.unit, priceCentavos: v.priceCentavos, dealerPriceCentavos: v.dealerPriceCentavos ?? null, isAvailable: v.isAvailable },
      });
    }
  }
  await db.syncCursor.upsert({ where: { name: "website.catalog" }, create: { name: "website.catalog", lastSyncedAt: new Date() }, update: { lastSyncedAt: new Date(), lastError: null } });
  return { products: products.length };
}
