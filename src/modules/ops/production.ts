import "server-only";

import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { toManilaYmd, type Ymd } from "@/lib/dates";
import { enqueueWebsiteRequest } from "@/lib/integrations/website/client";
import { saveGenerated } from "@/lib/uploads";
import { createBill } from "@/modules/accounting/service";

import { batchNumber, lineTotal, q3, scaleBom, suggestedQty, yearNumber } from "./calc";
import { renderPoPdf } from "./pdf";
import { TX, issue, lowStockAlert, num, receive } from "./stock";

export class ProductionError extends Error {}

const date = (d: Ymd) => new Date(`${d}T00:00:00Z`);

// ── BOMs and batches ────────────────────────────────────────────────────────

export async function saveBom(input: { productId: string; name: string; batchSize: number; lines: Array<{ stockItemId: string; qty: number }> }, actorId: string) {
  if (input.batchSize <= 0) throw new ProductionError("Enter the batch size.");
  if (!input.lines.length) throw new ProductionError("Add at least one raw material.");
  const bom = await db.bom.create({ data: { productId: input.productId, name: input.name, batchSize: input.batchSize, lines: { create: input.lines.map((l) => ({ stockItemId: l.stockItemId, qty: l.qty })) } } });
  await audit({ actorId, action: "CREATE", entity: "Bom", entityId: bom.id, after: input });
  return bom;
}

/** Plan a batch: materials are reserved (qtyReserved) so planning sees what's committed. */
export async function planBatch(input: { productId: string; bomId: string; colorName?: string | null; outputStockItemId: string; qtyPlanned: number; plannedDate: Ymd; operatorId?: string | null; notes?: string | null }, actorId: string) {
  const bom = await db.bom.findUniqueOrThrow({ where: { id: input.bomId }, include: { lines: true } });
  const needs = scaleBom(bom.lines.map((l) => ({ stockItemId: l.stockItemId, qty: num(l.qty) })), num(bom.batchSize), input.qtyPlanned);
  return db.$transaction(async (tx) => {
    const seq = (await tx.productionBatch.count({ where: { batchNo: { startsWith: `B-${input.plannedDate.replace(/-/g, "")}-` } } })) + 1;
    const b = await tx.productionBatch.create({
      data: { batchNo: batchNumber(input.plannedDate, seq), productId: input.productId, bomId: bom.id, colorName: input.colorName ?? null, outputStockItemId: input.outputStockItemId, qtyPlanned: input.qtyPlanned, plannedDate: date(input.plannedDate), operatorId: input.operatorId ?? null, notes: input.notes ?? null },
    });
    for (const n of needs) await tx.stockItem.update({ where: { id: n.stockItemId }, data: { qtyReserved: { increment: n.qty } } });
    await tx.calendarEvent.create({ data: { title: `Production ${b.batchNo}`, start: date(input.plannedDate), end: date(input.plannedDate), allDay: true, type: "PRODUCTION", visibility: "ROLES", roleKeys: ["ENGINEERING"], sourceType: "ProductionBatch", sourceId: b.id, createdById: actorId } });
    await audit({ actorId, action: "CREATE", entity: "ProductionBatch", entityId: b.id, after: { ...b, needs } }, tx);
    return b;
  }, TX);
}

async function batchNeeds(batchId: string) {
  const b = await db.productionBatch.findUniqueOrThrow({ where: { id: batchId } });
  if (!b.bomId) return { b, needs: [] as Array<{ stockItemId: string; qty: number }> };
  const bom = await db.bom.findUniqueOrThrow({ where: { id: b.bomId }, include: { lines: true } });
  return { b, needs: scaleBom(bom.lines.map((l) => ({ stockItemId: l.stockItemId, qty: num(l.qty) })), num(bom.batchSize), num(b.qtyPlanned)) };
}

/** Start: raw materials move out of stock (FIFO cost) into the batch; reservations released. */
export async function startBatch(batchId: string, actorId: string, override = false) {
  const { b, needs } = await batchNeeds(batchId);
  if (b.status !== "PLANNED") throw new ProductionError("Only a planned batch can start.");
  await db.$transaction(async (tx) => {
    for (const n of needs) {
      await issue(tx, { stockItemId: n.stockItemId, qty: n.qty, warehouse: "PLANT", type: "PRODUCTION_OUT", batchId: b.id, ref: b.batchNo, override, approvedById: override ? actorId : null }, actorId);
      await tx.stockItem.update({ where: { id: n.stockItemId }, data: { qtyReserved: { decrement: n.qty } } });
    }
    await tx.productionBatch.update({ where: { id: b.id }, data: { status: "IN_PROGRESS", startedAt: new Date(), operatorId: b.operatorId ?? actorId } });
    await audit({ actorId, action: "UPDATE", entity: "ProductionBatch", entityId: b.id, before: { status: b.status }, after: { status: "IN_PROGRESS" } }, tx);
  }, TX);
  await lowStockAlert(needs.map((n) => n.stockItemId));
}

export async function addQc(batchId: string, input: { test: string; result: string; passed: boolean; notes?: string | null }, actorId: string) {
  const b = await db.productionBatch.findUniqueOrThrow({ where: { id: batchId } });
  if (b.status !== "IN_PROGRESS" && b.status !== "QC") throw new ProductionError("QC is recorded on batches in progress.");
  await db.qcCheck.create({ data: { batchId, test: input.test, result: input.result, passed: input.passed, notes: input.notes ?? null, checkedById: actorId } });
  await db.productionBatch.update({ where: { id: batchId }, data: { status: "QC" } });
  await audit({ actorId, action: "CREATE", entity: "QcCheck", entityId: batchId, after: input });
}

/** Finish: output goes to finished goods at the batch's material cost per unit, with a lot number. */
export async function completeBatch(batchId: string, input: { qtyProduced: number; lot?: string | null }, actorId: string) {
  const b = await db.productionBatch.findUniqueOrThrow({ where: { id: batchId }, include: { qcChecks: true, movements: { where: { type: "PRODUCTION_OUT" } } } });
  if (b.status !== "QC" && b.status !== "IN_PROGRESS") throw new ProductionError("Start the batch first.");
  if (!b.qcChecks.length) throw new ProductionError("Record at least one QC check first.");
  if (b.qcChecks.some((c) => !c.passed)) throw new ProductionError("A QC check failed. Reject the batch or record a passing re-test.");
  if (!b.outputStockItemId) throw new ProductionError("Pick the finished-goods item for this batch.");
  if (input.qtyProduced <= 0) throw new ProductionError("Enter the output quantity.");
  const materials = b.movements.reduce((s, m) => s + m.totalCostCentavos, 0);
  const unit = Math.round(materials / input.qtyProduced);
  const lot = input.lot?.trim() || b.batchNo;
  await db.$transaction(async (tx) => {
    await receive(tx, { stockItemId: b.outputStockItemId!, qty: input.qtyProduced, unitCostCentavos: unit, warehouse: "PLANT", type: "PRODUCTION_IN", batchId: b.id, ref: b.batchNo, lot }, actorId);
    await tx.productionBatch.update({ where: { id: b.id }, data: { status: "COMPLETED", qtyProduced: input.qtyProduced, finishedAt: new Date(), lot, qcResult: "PASSED" } });
    await audit({ actorId, action: "UPDATE", entity: "ProductionBatch", entityId: b.id, before: { status: b.status }, after: { status: "COMPLETED", qtyProduced: input.qtyProduced, unitCostCentavos: unit, lot } }, tx);
  }, TX);
}

export async function rejectBatch(batchId: string, reason: string, actorId: string) {
  const b = await db.productionBatch.findUniqueOrThrow({ where: { id: batchId } });
  if (b.status === "COMPLETED") throw new ProductionError("This batch is already completed.");
  if (b.status === "PLANNED") {
    const { needs } = await batchNeeds(batchId);
    for (const n of needs) await db.stockItem.update({ where: { id: n.stockItemId }, data: { qtyReserved: { decrement: n.qty } } });
  }
  await db.productionBatch.update({ where: { id: batchId }, data: { status: b.status === "PLANNED" ? "CANCELLED" : "REJECTED", notes: `${b.notes ?? ""}\n${reason}`.trim(), finishedAt: new Date() } });
  await audit({ actorId, action: "UPDATE", entity: "ProductionBatch", entityId: batchId, before: { status: b.status }, after: { status: "REJECTED", reason } });
}

/**
 * Demand per finished-goods SKU: paid-but-unfulfilled website orders + accepted quotations +
 * open job orders' planned materials, against on hand and batches already planned.
 */
export async function demandView() {
  const items = await db.stockItem.findMany({ where: { itemType: "FINISHED", isActive: true }, orderBy: { sku: "asc" } });
  const demand = new Map<string, number>();
  const add = (sku: string | null | undefined, qty: number) => {
    if (!sku) return;
    const item = items.find((i) => i.sku === sku || sku.startsWith(`${i.sku}`) || i.sku.startsWith(sku));
    if (item) demand.set(item.id, (demand.get(item.id) ?? 0) + qty);
  };
  const orders = await db.websiteOrder.findMany({ where: { paymentStatus: "PAID", status: { in: ["PAID", "CONFIRMED", "PROCESSING"] } }, select: { snapshot: true } });
  for (const o of orders) for (const it of (o.snapshot as { items?: Array<{ productCode: string; variantKind: string; quantity: number }> }).items ?? []) add(`${it.productCode.replace(/\s+/g, "")}-${it.variantKind === "WHITE" ? "WHT" : it.variantKind === "BLACK" ? "BLK" : it.variantKind === "CUSTOM" ? "CUS" : "STD"}`, it.quantity);
  const quotes = await db.quotation.findMany({ where: { status: "ACCEPTED", jobOrders: { none: {} } }, include: { lines: true } });
  for (const q of quotes) for (const l of q.lines) if (l.kind === "PRODUCT") add(l.sku, num(l.quantity));
  const jobs = await db.jobOrder.findMany({ where: { status: { in: ["PLANNED", "ONGOING"] } }, select: { plannedMaterials: true } });
  for (const j of jobs) for (const m of (j.plannedMaterials as Array<{ sku: string | null; qty: number }> | null) ?? []) add(m.sku, m.qty);
  const planned = await db.productionBatch.groupBy({ by: ["outputStockItemId"], where: { status: { in: ["PLANNED", "IN_PROGRESS", "QC"] } }, _sum: { qtyPlanned: true } });
  return items
    .map((i) => {
      const d = q3(demand.get(i.id) ?? 0);
      const p = num(planned.find((x) => x.outputStockItemId === i.id)?._sum.qtyPlanned);
      return { id: i.id, sku: i.sku, name: i.name, unit: i.unit, demand: d, onHand: num(i.qtyOnHand), planned: p, suggest: suggestedQty(d, num(i.qtyOnHand), p) };
    })
    .filter((r) => r.demand > 0 || r.onHand > 0 || r.planned > 0);
}

/**
 * When a finished SKU runs out, offer (never automatic) to mark it unavailable on the website;
 * only when IT enabled catalog:write (setting website.catalogWrite).
 */
export async function setWebsiteAvailability(stockItemId: string, available: boolean, actorId: string) {
  const enabled = (await db.setting.findUnique({ where: { key: "website.catalogWrite" } }))?.value === true;
  if (!enabled) throw new ProductionError("IT hasn't enabled website catalog changes (catalog:write).");
  const item = await db.stockItem.findUniqueOrThrow({ where: { id: stockItemId }, include: { productVariant: true } });
  const sku = item.productVariant?.sku ?? item.sku;
  await enqueueWebsiteRequest({ method: "PATCH", path: `/variants/${encodeURIComponent(sku)}`, body: { isAvailable: available } }, { type: "StockItem", id: item.id });
  await audit({ actorId, action: "UPDATE", entity: "WebsiteVariant", entityId: sku, after: { isAvailable: available } });
}

// ── Purchasing ──────────────────────────────────────────────────────────────

export async function createPo(input: { supplierId: string; expectedDate?: Ymd | null; notes?: string | null; vatCentavos?: number; lines: Array<{ stockItemId: string; qty: number; unitCostCentavos: number }> }, actorId: string) {
  if (!input.lines.length) throw new ProductionError("Add at least one item.");
  const y = toManilaYmd().slice(0, 4);
  const n = await db.purchaseOrder.count({ where: { number: { startsWith: `PO-${y}-` } } });
  const lines = input.lines.map((l) => ({ ...l, lineTotalCentavos: lineTotal(l.qty, l.unitCostCentavos) }));
  const subtotal = lines.reduce((s, l) => s + l.lineTotalCentavos, 0);
  const vat = input.vatCentavos ?? 0;
  const po = await db.purchaseOrder.create({
    data: {
      number: yearNumber("PO", y, n + 1),
      supplierId: input.supplierId,
      orderDate: date(toManilaYmd()),
      expectedDate: input.expectedDate ? date(input.expectedDate) : null,
      notes: input.notes ?? null,
      subtotalCentavos: subtotal,
      vatCentavos: vat,
      totalCentavos: subtotal + vat,
      lines: { create: lines.map((l) => ({ stockItemId: l.stockItemId, qtyOrdered: l.qty, unitCostCentavos: l.unitCostCentavos, lineTotalCentavos: l.lineTotalCentavos })) },
    },
  });
  await audit({ actorId, action: "CREATE", entity: "PurchaseOrder", entityId: po.id, after: po });
  return po;
}

export async function approvePo(poId: string, actorId: string) {
  const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id: poId } });
  if (po.status !== "DRAFT") throw new ProductionError("Only a draft can be approved.");
  await db.purchaseOrder.update({ where: { id: poId }, data: { status: "APPROVED", approvedById: actorId } });
  await audit({ actorId, action: "APPROVE", entity: "PurchaseOrder", entityId: poId, before: { status: "DRAFT" }, after: { status: "APPROVED" } });
}

export async function poPdf(poId: string, actorId: string) {
  const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id: poId }, include: { supplier: true, lines: { include: { stockItem: true } } } });
  if (po.status === "DRAFT") throw new ProductionError("Approve the purchase order before sending it.");
  const approver = po.approvedById ? await db.user.findUnique({ where: { id: po.approvedById }, select: { name: true } }) : null;
  const pdf = await renderPoPdf({
    number: po.number,
    orderDate: po.orderDate,
    expectedDate: po.expectedDate,
    supplier: { name: po.supplier.name, address: po.supplier.address, phone: po.supplier.phone, email: po.supplier.email },
    lines: po.lines.map((l) => ({ name: l.stockItem.name, sku: l.stockItem.sku, qty: num(l.qtyOrdered), unit: l.stockItem.unit, unitCostCentavos: l.unitCostCentavos, lineTotalCentavos: l.lineTotalCentavos })),
    subtotalCentavos: po.subtotalCentavos,
    vatCentavos: po.vatCentavos,
    totalCentavos: po.totalCentavos,
    notes: po.notes,
    approvedBy: approver?.name ?? null,
  });
  const up = await saveGenerated(pdf, { name: `${po.number}.pdf`, mime: "application/pdf", ownerId: actorId, folder: "purchase-orders" });
  if (po.status === "APPROVED") await db.purchaseOrder.update({ where: { id: po.id }, data: { status: "SENT" } });
  return up.id;
}

/** Receive part or all of a PO into the plant warehouse (cost layers at the PO cost). */
export async function receivePo(poId: string, receipts: Array<{ lineId: string; qty: number }>, actorId: string) {
  const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id: poId }, include: { lines: true } });
  if (!["APPROVED", "SENT", "PARTIALLY_RECEIVED"].includes(po.status)) throw new ProductionError("Approve the purchase order first.");
  await db.$transaction(async (tx) => {
    for (const r of receipts) {
      if (r.qty <= 0) continue;
      const line = po.lines.find((l) => l.id === r.lineId);
      if (!line) throw new ProductionError("That line isn't on this purchase order.");
      const open = q3(num(line.qtyOrdered) - num(line.qtyReceived));
      if (r.qty > open + 1e-9) throw new ProductionError(`Only ${open} left to receive on a line.`);
      await receive(tx, { stockItemId: line.stockItemId, qty: r.qty, unitCostCentavos: line.unitCostCentavos, warehouse: "PLANT", type: "RECEIPT", purchaseOrderId: po.id, ref: po.number }, actorId);
      await tx.purchaseOrderLine.update({ where: { id: line.id }, data: { qtyReceived: { increment: r.qty } } });
    }
    const lines = await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: po.id } });
    const full = lines.every((l) => num(l.qtyReceived) >= num(l.qtyOrdered) - 1e-9);
    await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: full ? "RECEIVED" : "PARTIALLY_RECEIVED" } });
    await audit({ actorId, action: "UPDATE", entity: "PurchaseOrder", entityId: po.id, after: { receipts, status: full ? "RECEIVED" : "PARTIALLY_RECEIVED" } }, tx);
  }, TX);
}

/** Bill the PO to accounting: payables and input VAT, inventory as the debit. */
export async function billPo(poId: string, supplierBillNo: string, dueDate: Ymd, actorId: string) {
  const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id: poId }, include: { supplier: true } });
  if (!["RECEIVED", "PARTIALLY_RECEIVED"].includes(po.status)) throw new ProductionError("Receive the goods before billing.");
  let vendorId = po.supplier.vendorId;
  if (!vendorId) {
    const v = await db.vendor.create({ data: { name: po.supplier.name, email: po.supplier.email, phone: po.supplier.phone, address: po.supplier.address } });
    await db.supplier.update({ where: { id: po.supplierId }, data: { vendorId: v.id } });
    vendorId = v.id;
  }
  const inventory = await db.ledgerAccount.findFirstOrThrow({ where: { systemKey: "INVENTORY_RAW" } });
  const bill = await createBill({ vendorId, number: supplierBillNo, date: toManilaYmd(), dueDate, subtotal: po.subtotalCentavos, vat: po.vatCentavos, expenseAccountId: inventory.id, memo: po.number }, actorId);
  await db.bill.update({ where: { id: bill.id }, data: { purchaseOrderId: po.id } });
  await db.purchaseOrder.update({ where: { id: po.id }, data: { status: "BILLED" } });
  return bill;
}
