import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { isLowStock } from "@/modules/ops/calc";
import { AvailabilityButton, CountForm, ItemForm, MoveForm, PoActions, PoForm, SupplierForm } from "@/modules/ops/components/stock-client";
import { ensureWarehouses } from "@/modules/ops/stock";

export const metadata: Metadata = { title: "Inventory" };

const TABS = [
  ["items", "Items"],
  ["movements", "Movements"],
  ["count", "Stock count"],
  ["purchasing", "Purchase orders"],
  ["suppliers", "Suppliers"],
] as const;
const TYPE: Record<string, string> = { RAW: "Raw material", FINISHED: "Finished good", PACKAGING: "Packaging", TOOL: "Tool / PPE" };
const n = (d: unknown) => Number(d ?? 0);

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ tab?: string; low?: string; wh?: string }> }) {
  const { user } = await requireUser({ permission: "inventory.view", path: "/engineering/inventory" });
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "items";
  const manage = can(user, "inventory.manage");
  const warehouses = await ensureWarehouses();
  const items = await db.stockItem.findMany({ where: { isActive: true }, orderBy: [{ itemType: "asc" }, { sku: "asc" }], include: { balances: true, productVariant: { select: { sku: true, isAvailable: true } } } });
  const low = items.filter((i) => isLowStock(n(i.qtyOnHand), n(i.reorderPoint)));
  const opts = items.map((i) => ({ id: i.id, label: `${i.sku} · ${i.name}` }));
  const whOpts = warehouses.map((w) => ({ id: w.code, label: w.name }));
  const catalogWrite = (await db.setting.findUnique({ where: { key: "website.catalogWrite" } }))?.value === true;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Inventory</h1>
        <p className="text-sm text-muted-foreground">Raw materials, finished goods (website SKUs), packaging and tools across the plant, production and trucks. FIFO costing.</p>
      </div>
      {low.length ? (
        <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="status">
          <span className="font-medium">{low.length} item(s) at or below the reorder point:</span> {low.map((i) => i.name).join(", ")}.{" "}
          {manage ? (
            <Link className="underline underline-offset-2" href="?tab=purchasing">
              Create a purchase order
            </Link>
          ) : null}
        </div>
      ) : null}
      <nav aria-label="Inventory sections" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map(([k, l]) => (
          <Link key={k} href={`?tab=${k}`} aria-current={k === tab ? "page" : undefined} className={cn("-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm whitespace-nowrap", k === tab ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {l}
          </Link>
        ))}
      </nav>
      {tab === "items" ? (
        <>
          {manage ? (
            <Card>
              <CardHeader>
                <CardTitle>Add an item</CardTitle>
              </CardHeader>
              <CardContent>
                <ItemForm variants={(await db.productVariant.findMany({ orderBy: { sku: "asc" }, select: { id: true, sku: true } })).map((v) => ({ id: v.id, label: v.sku }))} />
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardContent className="pt-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead>Type</TableHead>
                    {warehouses.map((w) => (
                      <TableHead key={w.id} className="text-right">
                        {w.name}
                      </TableHead>
                    ))}
                    <TableHead className="text-right">Reserved</TableHead>
                    <TableHead className="text-right">Reorder at</TableHead>
                    <TableHead className="text-right">Unit cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.filter((i) => !sp.low || low.includes(i)).map((i) => (
                    <TableRow key={i.id} className={cn(low.includes(i) && "bg-warning/5")}>
                      <TableCell>
                        <span className="font-medium">{i.name}</span>
                        <span className="block text-xs text-muted-foreground">{i.sku}</span>
                        {i.itemType === "FINISHED" && manage && catalogWrite && i.productVariant ? (
                          n(i.qtyOnHand) <= 0 && i.productVariant.isAvailable ? <AvailabilityButton id={i.id} available={false} /> : n(i.qtyOnHand) > 0 && !i.productVariant.isAvailable ? <AvailabilityButton id={i.id} available /> : null
                        ) : null}
                      </TableCell>
                      <TableCell>{TYPE[i.itemType]}</TableCell>
                      {warehouses.map((w) => (
                        <TableCell key={w.id} className="text-right tabular-nums">
                          {n(i.balances.find((b) => b.warehouseId === w.id)?.qty) || "—"}
                        </TableCell>
                      ))}
                      <TableCell className="text-right tabular-nums">{n(i.qtyReserved) || "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{n(i.reorderPoint) || "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatPHP(i.unitCostCentavos)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      ) : tab === "movements" ? (
        <>
          {manage && items.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Transfer or adjust</CardTitle>
                <CardDescription>Stock never goes below zero. Adjustments need a reason; large ones need Admin approval.</CardDescription>
              </CardHeader>
              <CardContent>
                <MoveForm items={opts} warehouses={whOpts} canApprove={can(user, "inventory.approve")} />
              </CardContent>
            </Card>
          ) : null}
          <Movements />
        </>
      ) : tab === "count" ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-2">
            <div>
              <CardTitle>Stock count</CardTitle>
              <CardDescription>Enter what you counted; variances post as count adjustments.</CardDescription>
            </div>
            <form className="flex items-end gap-2">
              <input type="hidden" name="tab" value="count" />
              <label className="text-sm">
                <span className="sr-only">Location</span>
                <select name="wh" defaultValue={sp.wh ?? "PLANT"} className="h-11 rounded-lg border border-input bg-transparent px-3 text-sm sm:h-9">
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.code}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="min-h-11 rounded-lg border px-3 text-sm hover:bg-muted sm:min-h-9">
                Open
              </button>
            </form>
          </CardHeader>
          <CardContent>
            {manage ? (
              <CountForm
                warehouse={sp.wh ?? "PLANT"}
                items={items.map((i) => ({ id: i.id, label: `${i.sku} · ${i.name}`, unit: i.unit, system: n(i.balances.find((b) => b.warehouseId === warehouses.find((w) => w.code === (sp.wh ?? "PLANT"))?.id)?.qty) }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Only inventory managers post counts.</p>
            )}
          </CardContent>
        </Card>
      ) : tab === "purchasing" ? (
        <Purchasing manage={manage} items={items.map((i) => ({ id: i.id, label: `${i.sku} · ${i.name}`, cost: i.unitCostCentavos }))} />
      ) : (
        <Suppliers manage={manage} />
      )}
    </div>
  );
}

async function Movements() {
  const rows = await db.stockMovement.findMany({ orderBy: { occurredAt: "desc" }, take: 100, include: { stockItem: { select: { sku: true, name: true, unit: true } }, fromWarehouse: { select: { name: true } }, toWarehouse: { select: { name: true } } } });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent movements</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Item</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead>From → to</TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead>Reference</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="whitespace-nowrap">{formatManila(m.occurredAt, "MMM d, h:mm a")}</TableCell>
                <TableCell>{m.stockItem.name}</TableCell>
                <TableCell>{m.type.replace("_", " ").toLowerCase()}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {Number(m.qty)} {m.stockItem.unit}
                </TableCell>
                <TableCell>
                  {m.fromWarehouse?.name ?? "—"} → {m.toWarehouse?.name ?? "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums">{m.totalCostCentavos ? formatPHP(m.totalCostCentavos) : "—"}</TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {m.ref ?? ""} {m.reason ?? ""}
                  {m.override ? " · override" : ""}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

async function Purchasing({ manage, items }: { manage: boolean; items: Array<{ id: string; label: string; cost: number }> }) {
  const [pos, suppliers] = await Promise.all([
    db.purchaseOrder.findMany({ orderBy: { createdAt: "desc" }, take: 50, include: { supplier: { select: { name: true } }, lines: { include: { stockItem: { select: { name: true, unit: true } } } } } }),
    db.supplier.findMany({ where: { deletedAt: null, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <div className="space-y-4">
      {manage ? (
        <Card>
          <CardHeader>
            <CardTitle>New purchase order</CardTitle>
            <CardDescription>Approve → PDF to the supplier → receive (partial or full) → bill to accounting.</CardDescription>
          </CardHeader>
          <CardContent>{suppliers.length && items.length ? <PoForm suppliers={suppliers.map((s) => ({ id: s.id, label: s.name }))} items={items} /> : <p className="text-sm text-muted-foreground">Add a supplier and an item first.</p>}</CardContent>
        </Card>
      ) : null}
      <Card>
        <CardContent className="space-y-3 pt-6">
          {pos.length ? (
            pos.map((po) => (
              <div key={po.id} className="rounded-lg border p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {po.number} · {po.supplier.name} · {formatPHP(po.totalCentavos)}
                  </span>
                  <StatusBadge status={po.status === "RECEIVED" || po.status === "BILLED" ? "APPROVED" : po.status === "DRAFT" ? "DRAFT" : "PENDING"} label={po.status.charAt(0) + po.status.slice(1).toLowerCase().replace("_", " ")} />
                </div>
                <ul className="mb-2 text-xs text-muted-foreground">
                  {po.lines.map((l) => (
                    <li key={l.id}>
                      {l.stockItem.name}: {Number(l.qtyReceived)}/{Number(l.qtyOrdered)} {l.stockItem.unit} received
                    </li>
                  ))}
                </ul>
                {manage ? <PoActions po={{ id: po.id, number: po.number, status: po.status, lines: po.lines.map((l) => ({ id: l.id, label: l.stockItem.name, open: Number(l.qtyOrdered) - Number(l.qtyReceived) })) }} today={toManilaYmd()} /> : null}
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No purchase orders yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

async function Suppliers({ manage }: { manage: boolean }) {
  const rows = await db.supplier.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" } });
  return (
    <div className="space-y-4">
      {manage ? (
        <Card>
          <CardHeader>
            <CardTitle>Add a supplier</CardTitle>
          </CardHeader>
          <CardContent>
            <SupplierForm />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardContent className="pt-6">
          {rows.length ? (
            <ul className="divide-y text-sm">
              {rows.map((s) => (
                <li key={s.id} className="py-2">
                  <span className="font-medium">{s.name}</span>
                  <span className="block text-xs text-muted-foreground">{[s.contact, s.phone, s.email, s.address].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No suppliers yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
