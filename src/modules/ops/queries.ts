import "server-only";

import { db } from "@/lib/db";

import type { VariantOption } from "./components/engineering-client";

/** Catalog variants for quotations, from the website sync. */
export async function variantOptions(): Promise<VariantOption[]> {
  const rows = await db.productVariant.findMany({ where: { product: { isActive: true } }, include: { product: true }, orderBy: [{ product: { name: "asc" } }, { sku: "asc" }] });
  return rows.map((v) => ({
    id: v.id,
    label: `${v.product.code ?? ""} ${v.product.name} · ${v.kind.toLowerCase()}`.trim(),
    sku: v.sku,
    unit: v.unit ?? v.product.unit,
    priceCentavos: v.priceCentavos,
    coverage: v.product.coverageSqmPerUnit,
    colors: ((v.product.colors as Array<{ name: string }> | null) ?? []).map((c) => c.name),
  }));
}

export async function customerOptions() {
  return db.customer.findMany({ where: { deletedAt: null, mergedIntoId: null }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 1000 });
}

export async function vatDefaults() {
  const [mode, rate] = await Promise.all([db.setting.findUnique({ where: { key: "crm.vatMode" } }), db.setting.findUnique({ where: { key: "crm.vatRateBps" } })]);
  return { mode: ((mode?.value as string | undefined) === "EXCLUSIVE" ? "EXCLUSIVE" : "INCLUSIVE") as "INCLUSIVE" | "EXCLUSIVE", rateBps: (rate?.value as number | undefined) ?? 1200 };
}
