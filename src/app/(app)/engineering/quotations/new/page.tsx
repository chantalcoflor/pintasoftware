import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { addDays, toManilaYmd } from "@/lib/dates";
import { QuotationEditor } from "@/modules/ops/components/engineering-client";
import { unitsNeeded } from "@/modules/ops/calc";
import { customerOptions, variantOptions, vatDefaults } from "@/modules/ops/queries";

export const metadata: Metadata = { title: "New quotation" };

/** ?lead=… or ?inspection=… prefill the customer; an inspection's paint system prefills the products. ?revise=… copies a quotation. */
export default async function NewQuotationPage({ searchParams }: { searchParams: Promise<{ lead?: string; inspection?: string; revise?: string }> }) {
  await requireUser({ permission: "crm.manage", path: "/engineering/quotations/new" });
  const sp = await searchParams;
  const [customers, variants, vat] = await Promise.all([customerOptions(), variantOptions(), vatDefaults()]);
  const today = toManilaYmd();
  const lead = sp.lead ? await db.lead.findUnique({ where: { id: sp.lead } }) : null;
  const insp = sp.inspection ? await db.siteInspection.findUnique({ where: { id: sp.inspection } }) : null;
  const old = sp.revise ? await db.quotation.findUnique({ where: { id: sp.revise }, include: { lines: { orderBy: { sortOrder: "asc" } } } }) : null;
  let initial;
  if (old) {
    initial = {
      customerId: old.customerId,
      leadId: old.leadId,
      inspectionId: old.inspectionId,
      discount: String(old.discountCentavos / 100),
      notes: old.notes ?? "",
      terms: old.terms ?? "",
      lines: old.lines.map((l) => ({ kind: l.kind, productVariantId: l.productVariantId, description: l.description, colorName: l.colorName ?? "", unit: l.unit, quantity: String(Number(l.quantity)), unitPrice: String(l.unitPriceCentavos / 100), priceOverrideReason: l.priceOverrideReason ?? "" })),
    };
  } else if (insp || lead) {
    const steps = (insp?.paintSystem as Array<{ productCode: string; coats: number }> | null) ?? [];
    const area = insp?.areaSqm ?? lead?.approxAreaSqm ?? null;
    const lines = steps.flatMap((st) => {
      const v = variants.find((x) => x.label.toUpperCase().startsWith(st.productCode.toUpperCase()));
      if (!v) return [];
      const q = unitsNeeded(area ?? 0, st.coats, v.coverage);
      return [{ kind: "PRODUCT" as const, productVariantId: v.id, description: v.label, colorName: v.colors[0] ?? "", unit: v.unit, quantity: String(q ?? 1), unitPrice: v.priceCentavos !== null ? String(v.priceCentavos / 100) : "", priceOverrideReason: "" }];
    });
    initial = { customerId: insp?.customerId ?? lead?.customerId ?? customers[0]?.id ?? "", leadId: lead?.id ?? insp?.leadId ?? null, inspectionId: insp?.id ?? null, area, lines };
  }
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link href="/engineering/quotations" className="underline-offset-4 hover:underline">
            Quotations
          </Link>{" "}
          / {old ? `Revise ${old.number}` : "New"}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{old ? `Revise ${old.number}` : "New quotation"}</h1>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Lines</CardTitle>
          <CardDescription>
            Prices come from the website. A different price needs a reason; discounts above the limit need Admin. {variants.length ? "" : "[CONFIRM] The catalog hasn't synced from the website yet; use service lines or connect the website API."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {customers.length ? (
            <QuotationEditor customers={customers} variants={variants} today={today} validUntil={addDays(today, 30)} vatMode={vat.mode} vatRateBps={vat.rateBps} initial={initial} reviseOf={old?.id} />
          ) : (
            <p className="text-sm text-muted-foreground">No customers yet. They arrive from the website and the inbox.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
