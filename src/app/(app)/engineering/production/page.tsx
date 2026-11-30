import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { BatchButtons, BatchForm, BomForm } from "@/modules/ops/components/stock-client";
import { demandView } from "@/modules/ops/production";

export const metadata: Metadata = { title: "Production" };

const TABS = [
  ["batches", "Batches"],
  ["demand", "Demand"],
  ["formulas", "Formulas"],
] as const;
const TONE: Record<string, string> = { PLANNED: "DRAFT", IN_PROGRESS: "COMPUTED", QC: "PENDING", COMPLETED: "APPROVED", REJECTED: "REJECTED", CANCELLED: "CANCELLED" };

export default async function ProductionPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { user } = await requireUser({ permission: "production.view", path: "/engineering/production" });
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "batches";
  const manage = can(user, "production.manage");
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Production</h1>
        <p className="text-sm text-muted-foreground">Formulas, batches with QC and lot numbers, and what to make next. Output goes into finished-goods stock.</p>
      </div>
      <nav aria-label="Production sections" className="flex gap-1 border-b">
        {TABS.map(([k, l]) => (
          <Link key={k} href={`?tab=${k}`} aria-current={k === tab ? "page" : undefined} className={cn("-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm", k === tab ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {l}
          </Link>
        ))}
      </nav>
      {tab === "batches" ? <Batches manage={manage} /> : tab === "demand" ? <Demand /> : <Formulas manage={manage} />}
    </div>
  );
}

async function Batches({ manage }: { manage: boolean }) {
  const [batches, boms, finished] = await Promise.all([
    db.productionBatch.findMany({ orderBy: { plannedDate: "desc" }, take: 60, include: { product: { select: { name: true } }, qcChecks: { orderBy: { checkedAt: "asc" } } } }),
    db.bom.findMany({ where: { isActive: true }, include: { product: { select: { name: true } } }, orderBy: { createdAt: "desc" } }),
    db.stockItem.findMany({ where: { itemType: "FINISHED", isActive: true }, orderBy: { sku: "asc" }, select: { id: true, sku: true, name: true } }),
  ]);
  return (
    <div className="space-y-4">
      {manage ? (
        <Card>
          <CardHeader>
            <CardTitle>Plan a batch</CardTitle>
            <CardDescription>Raw materials are reserved now and issued when the batch starts.</CardDescription>
          </CardHeader>
          <CardContent>
            {boms.length && finished.length ? (
              <BatchForm boms={boms.map((b) => ({ id: b.id, label: `${b.product.name} · ${b.name} (per ${Number(b.batchSize)})`, productId: b.productId }))} finished={finished.map((f) => ({ id: f.id, label: `${f.sku} · ${f.name}` }))} today={toManilaYmd()} />
            ) : (
              <p className="text-sm text-muted-foreground">Add a formula and a finished-goods item first.</p>
            )}
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardContent className="space-y-3 pt-6">
          {batches.length ? (
            batches.map((b) => (
              <div key={b.id} className="rounded-lg border p-3 text-sm">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {b.batchNo} · {b.product.name}
                    {b.colorName ? ` (${b.colorName})` : ""} · {Number(b.qtyPlanned)} planned
                    {b.qtyProduced ? ` · ${Number(b.qtyProduced)} produced` : ""} · {formatManila(b.plannedDate, "MMM d")}
                    {b.lot ? ` · lot ${b.lot}` : ""}
                  </span>
                  <StatusBadge status={TONE[b.status] ?? b.status} label={b.status.charAt(0) + b.status.slice(1).toLowerCase().replace("_", " ")} />
                </div>
                {b.qcChecks.length ? (
                  <ul className="mb-2 text-xs text-muted-foreground">
                    {b.qcChecks.map((q) => (
                      <li key={q.id} className={q.passed ? "" : "text-danger"}>
                        {q.test.replace("_", " ").toLowerCase()}: {q.result} · {q.passed ? "pass" : "fail"}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {manage ? <BatchButtons id={b.id} status={b.status} batchNo={b.batchNo} /> : null}
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No batches yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

async function Demand() {
  const rows = await demandView();
  return (
    <Card>
      <CardHeader>
        <CardTitle>What to make next</CardTitle>
        <CardDescription>Paid website orders not yet fulfilled, accepted quotations and open job orders, against finished goods on hand and batches already planned.</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">Demand</TableHead>
                <TableHead className="text-right">On hand</TableHead>
                <TableHead className="text-right">Planned</TableHead>
                <TableHead className="text-right">Suggested batch</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    {r.name} <span className="text-xs text-muted-foreground">{r.sku}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.demand}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.onHand}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.planned}</TableCell>
                  <TableCell className={cn("text-right font-medium tabular-nums", r.suggest > 0 && "text-warning")}>
                    {r.suggest ? `${r.suggest} ${r.unit}` : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">No finished-goods demand right now.</p>
        )}
      </CardContent>
    </Card>
  );
}

async function Formulas({ manage }: { manage: boolean }) {
  const [boms, products, raws] = await Promise.all([
    db.bom.findMany({ include: { product: { select: { name: true } }, lines: { include: { stockItem: { select: { name: true, unit: true } } } } }, orderBy: { createdAt: "desc" } }),
    db.product.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    db.stockItem.findMany({ where: { itemType: { in: ["RAW", "PACKAGING"] }, isActive: true }, orderBy: { sku: "asc" }, select: { id: true, sku: true, name: true } }),
  ]);
  return (
    <div className="space-y-4">
      {manage ? (
        <Card>
          <CardHeader>
            <CardTitle>New formula (BOM)</CardTitle>
            <CardDescription>Raw materials and quantities for one batch size.</CardDescription>
          </CardHeader>
          <CardContent>
            {products.length && raws.length ? <BomForm products={products.map((p) => ({ id: p.id, label: `${p.code ?? ""} ${p.name}`.trim() }))} raws={raws.map((r) => ({ id: r.id, label: `${r.sku} · ${r.name}` }))} /> : <p className="text-sm text-muted-foreground">Sync the catalog and add raw materials first.</p>}
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardContent className="space-y-2 pt-6">
          {boms.length ? (
            boms.map((b) => (
              <div key={b.id} className="rounded-lg border p-3 text-sm">
                <p className="font-medium">
                  {b.product.name} · {b.name} · per {Number(b.batchSize)}
                </p>
                <ul className="text-xs text-muted-foreground">
                  {b.lines.map((l) => (
                    <li key={l.id}>
                      {l.stockItem.name}: {Number(l.qty)} {l.stockItem.unit}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No formulas yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
