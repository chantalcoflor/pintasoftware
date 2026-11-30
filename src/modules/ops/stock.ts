import "server-only";

import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { notify, usersWithRoles } from "@/lib/notify";
import type { Prisma } from "@/generated/prisma/client";

import { StockError, adjustmentNeedsApproval, assertCanIssue, countVariance, fifoConsume, isLowStock, q3 } from "./calc";

type Tx = Prisma.TransactionClient;
const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? 0 : Number(d));
export const TX = { timeout: 30_000, maxWait: 10_000 };

export const DEFAULT_WAREHOUSES = [
  { code: "PLANT", name: "Plant warehouse", kind: "WAREHOUSE" },
  { code: "PROD", name: "Production", kind: "PRODUCTION" },
  { code: "TRUCK", name: "Truck / site", kind: "SITE" },
] as const;

export async function ensureWarehouses() {
  for (const w of DEFAULT_WAREHOUSES) await db.warehouse.upsert({ where: { code: w.code }, create: { ...w }, update: {} });
  return db.warehouse.findMany({ where: { isActive: true }, orderBy: { code: "asc" } });
}

async function warehouseId(tx: Tx, codeOrId?: string | null) {
  const w = codeOrId ? await tx.warehouse.findFirst({ where: { OR: [{ id: codeOrId }, { code: codeOrId }] } }) : await tx.warehouse.findUnique({ where: { code: "PLANT" } });
  if (!w) throw new StockError("Pick a warehouse.");
  return w.id;
}

async function bump(tx: Tx, stockItemId: string, whId: string, delta: number) {
  await tx.stockBalance.upsert({ where: { stockItemId_warehouseId: { stockItemId, warehouseId: whId } }, create: { stockItemId, warehouseId: whId, qty: delta }, update: { qty: { increment: delta } } });
  await tx.stockItem.update({ where: { id: stockItemId }, data: { qtyOnHand: { increment: delta } } });
}

async function balanceAt(tx: Tx, stockItemId: string, whId: string) {
  return num((await tx.stockBalance.findUnique({ where: { stockItemId_warehouseId: { stockItemId, warehouseId: whId } } }))?.qty);
}

export interface MoveMeta {
  ref?: string | null;
  jobOrderId?: string | null;
  batchId?: string | null;
  purchaseOrderId?: string | null;
  reason?: string | null;
}

/** Stock in: a FIFO cost layer at the given cost (receipt, production output, positive adjustment). */
export async function receive(tx: Tx, input: { stockItemId: string; qty: number; unitCostCentavos: number; warehouse?: string | null; type?: "RECEIPT" | "PRODUCTION_IN" | "ADJUSTMENT" | "COUNT"; lot?: string | null } & MoveMeta, actorId: string | null) {
  const qty = q3(input.qty);
  if (qty <= 0) throw new StockError("Enter a quantity above zero.");
  const wh = await warehouseId(tx, input.warehouse);
  await tx.stockCostLayer.create({ data: { stockItemId: input.stockItemId, receivedAt: new Date(), qtyIn: qty, qtyRemaining: qty, unitCostCentavos: input.unitCostCentavos, lot: input.lot ?? null } });
  await bump(tx, input.stockItemId, wh, qty);
  if (input.type === "RECEIPT" || input.type === "PRODUCTION_IN") await tx.stockItem.update({ where: { id: input.stockItemId }, data: { unitCostCentavos: input.unitCostCentavos } });
  return tx.stockMovement.create({
    data: {
      stockItemId: input.stockItemId,
      type: input.type ?? "RECEIPT",
      qty,
      toWarehouseId: wh,
      unitCostCentavos: input.unitCostCentavos,
      totalCostCentavos: Math.round(qty * input.unitCostCentavos),
      ref: input.ref ?? null,
      jobOrderId: input.jobOrderId ?? null,
      batchId: input.batchId ?? null,
      purchaseOrderId: input.purchaseOrderId ?? null,
      reason: input.reason ?? null,
      createdById: actorId,
    },
  });
}

/** Stock out at FIFO cost (issue to a job, production use, sale, negative adjustment). */
export async function issue(tx: Tx, input: { stockItemId: string; qty: number; warehouse?: string | null; type?: "ISSUE" | "PRODUCTION_OUT" | "SALE" | "ADJUSTMENT" | "COUNT"; override?: boolean; approvedById?: string | null } & MoveMeta, actorId: string | null) {
  const qty = q3(input.qty);
  const wh = await warehouseId(tx, input.warehouse);
  const item = await tx.stockItem.findUniqueOrThrow({ where: { id: input.stockItemId } });
  assertCanIssue(await balanceAt(tx, item.id, wh), qty, input.override);
  const layers = await tx.stockCostLayer.findMany({ where: { stockItemId: item.id, qtyRemaining: { gt: 0 } }, orderBy: { receivedAt: "asc" } });
  const r = fifoConsume(
    layers.map((l) => ({ id: l.id, qtyRemaining: num(l.qtyRemaining), unitCostCentavos: l.unitCostCentavos })),
    qty,
    item.unitCostCentavos,
  );
  for (const d of r.draws) await tx.stockCostLayer.update({ where: { id: d.id }, data: { qtyRemaining: { decrement: d.qty } } });
  await bump(tx, item.id, wh, -qty);
  return tx.stockMovement.create({
    data: {
      stockItemId: item.id,
      type: input.type ?? "ISSUE",
      qty,
      fromWarehouseId: wh,
      unitCostCentavos: qty ? Math.round(r.costCentavos / qty) : 0,
      totalCostCentavos: r.costCentavos,
      ref: input.ref ?? null,
      jobOrderId: input.jobOrderId ?? null,
      batchId: input.batchId ?? null,
      reason: input.reason ?? null,
      override: Boolean(input.override),
      approvedById: input.approvedById ?? null,
      createdById: actorId,
    },
  });
}

export async function transfer(input: { stockItemId: string; qty: number; from: string; to: string; reason?: string }, actorId: string) {
  return db.$transaction(async (tx) => {
    const from = await warehouseId(tx, input.from);
    const to = await warehouseId(tx, input.to);
    if (from === to) throw new StockError("Pick two different locations.");
    const qty = q3(input.qty);
    assertCanIssue(await balanceAt(tx, input.stockItemId, from), qty);
    await bump(tx, input.stockItemId, from, -qty);
    await bump(tx, input.stockItemId, to, qty);
    const m = await tx.stockMovement.create({ data: { stockItemId: input.stockItemId, type: "TRANSFER", qty, fromWarehouseId: from, toWarehouseId: to, reason: input.reason ?? null, createdById: actorId } });
    await audit({ actorId, action: "CREATE", entity: "StockMovement", entityId: m.id, after: m }, tx);
    return m;
  }, TX);
}

/** Adjust by ±qty with a reason; large adjustments need an approver with inventory.approve. */
export async function adjust(input: { stockItemId: string; delta: number; warehouse?: string | null; reason: string; approvedById?: string | null }, actorId: string) {
  if (!input.reason.trim()) throw new StockError("Give a reason for the adjustment.");
  return db.$transaction(async (tx) => {
    const item = await tx.stockItem.findUniqueOrThrow({ where: { id: input.stockItemId } });
    if (adjustmentNeedsApproval(input.delta, item.unitCostCentavos) && !input.approvedById) throw new StockError("This adjustment is large; an Admin must approve it.");
    const m =
      input.delta > 0
        ? await receive(tx, { stockItemId: item.id, qty: input.delta, unitCostCentavos: item.unitCostCentavos, warehouse: input.warehouse, type: "ADJUSTMENT", reason: input.reason }, actorId)
        : await issue(tx, { stockItemId: item.id, qty: -input.delta, warehouse: input.warehouse, type: "ADJUSTMENT", reason: input.reason, override: Boolean(input.approvedById), approvedById: input.approvedById }, actorId);
    await audit({ actorId, action: "CREATE", entity: "StockMovement", entityId: m.id, after: { ...m, reason: input.reason } }, tx);
    return m;
  }, TX);
}

/** Stock count: post the variance per item and return the report. */
export async function postCount(warehouse: string, counts: Array<{ stockItemId: string; counted: number }>, actorId: string) {
  return db.$transaction(async (tx) => {
    const wh = await warehouseId(tx, warehouse);
    const report: Array<{ stockItemId: string; system: number; counted: number; variance: number }> = [];
    for (const c of counts) {
      const system = await balanceAt(tx, c.stockItemId, wh);
      const variance = countVariance(system, c.counted);
      report.push({ stockItemId: c.stockItemId, system, counted: c.counted, variance });
      if (variance === 0) continue;
      const item = await tx.stockItem.findUniqueOrThrow({ where: { id: c.stockItemId } });
      if (variance > 0) await receive(tx, { stockItemId: item.id, qty: variance, unitCostCentavos: item.unitCostCentavos, warehouse: wh, type: "COUNT", reason: "Stock count" }, actorId);
      else await issue(tx, { stockItemId: item.id, qty: -variance, warehouse: wh, type: "COUNT", reason: "Stock count", override: true, approvedById: actorId }, actorId);
    }
    await audit({ actorId, action: "CREATE", entity: "StockCount", entityId: wh, after: report }, tx);
    return report;
  }, TX);
}

/** Low-stock check after stock goes out: tell Engineering once per item per day. */
export async function lowStockAlert(stockItemIds: string[]) {
  const items = await db.stockItem.findMany({ where: { id: { in: stockItemIds } } });
  const low = items.filter((i) => isLowStock(num(i.qtyOnHand), num(i.reorderPoint)));
  if (!low.length) return 0;
  const to = await usersWithRoles(["ENGINEERING"]);
  for (const i of low) await notify(to, { title: `Low stock: ${i.name}`, body: `${num(i.qtyOnHand)} ${i.unit} left (reorder at ${num(i.reorderPoint)}).`, href: `/engineering/inventory?tab=items&low=1`, kind: "STOCK" }).catch(() => 0);
  return low.length;
}

export { num };
