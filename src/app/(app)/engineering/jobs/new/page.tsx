import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { NewJobForm } from "@/modules/ops/components/engineering-client";
import { customerOptions } from "@/modules/ops/queries";

export const metadata: Metadata = { title: "New job order" };

export default async function NewJobPage({ searchParams }: { searchParams: Promise<{ quotation?: string; lead?: string }> }) {
  await requireUser({ permission: "ops.manage", path: "/engineering/jobs/new" });
  const sp = await searchParams;
  const customers = await customerOptions();
  const q = sp.quotation ? await db.quotation.findUnique({ where: { id: sp.quotation }, include: { lines: true, inspection: true, lead: true } }) : null;
  const lead = !q && sp.lead ? await db.lead.findUnique({ where: { id: sp.lead } }) : null;
  const prefill = q
    ? { id: q.id, customerId: q.customerId, title: `${q.lines.find((l) => l.kind === "PRODUCT")?.description ?? "Application"} (${q.number})`, address: q.inspection?.address ?? q.lead?.projectAddress ?? "", scope: q.lines.map((l) => `- ${l.description}${l.colorName ? ` (${l.colorName})` : ""}: ${Number(l.quantity)} ${l.unit}`).join("\n"), total: q.totalCentavos }
    : null;
  const list = lead?.customerId ? customers.filter((c) => c.id === lead.customerId).concat(customers.filter((c) => c.id !== lead.customerId)) : customers;
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link href="/engineering/jobs" className="underline-offset-4 hover:underline">
            Job orders
          </Link>{" "}
          / New
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">New job order{q ? ` from ${q.number}` : ""}</h1>
      </div>
      <Card>
        <CardContent className="pt-6">{list.length ? <NewJobForm customers={list} quotation={prefill} today={toManilaYmd()} /> : <p className="text-sm text-muted-foreground">No customers yet.</p>}</CardContent>
      </Card>
    </div>
  );
}
