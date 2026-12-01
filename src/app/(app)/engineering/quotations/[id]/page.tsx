import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { ShareToChat } from "@/modules/chat/components/share-to-chat";
import { chatsForShare } from "@/modules/chat/service";
import { QuotationButtons } from "@/modules/ops/components/engineering-client";
import { quotationPdf } from "@/modules/ops/service";

export const metadata: Metadata = { title: "Quotation" };

const TONE: Record<string, string> = { DRAFT: "DRAFT", SENT: "PENDING", ACCEPTED: "APPROVED", REJECTED: "REJECTED", EXPIRED: "CANCELLED" };

export default async function QuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requireUser({ permission: "crm.view", path: `/engineering/quotations/${id}` });
  const q = await db.quotation.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: "asc" } }, customer: true, lead: { select: { reference: true } }, jobOrders: { select: { id: true, number: true } } } });
  if (!q) notFound();
  const pdfId = q.pdfUploadId ?? (await quotationPdf(q.id, user.id));
  const revisions = await db.quotation.findMany({ where: { baseNumber: q.baseNumber, NOT: { id: q.id } }, orderBy: { revision: "asc" }, select: { id: true, number: true, status: true } });
  const conv = q.leadId ? await db.conversation.findFirst({ where: { leadId: q.leadId } }) : null;
  const manage = can(user, "crm.manage");
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            <Link href="/engineering/quotations" className="underline-offset-4 hover:underline">
              Quotations
            </Link>{" "}
            / {q.number}
          </p>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
            {q.number} <StatusBadge status={TONE[q.status] ?? q.status} label={q.status.charAt(0) + q.status.slice(1).toLowerCase()} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {q.customer.name} · issued {formatManila(q.issueDate, "MMM d, yyyy")} · valid until {formatManila(q.validUntil, "MMM d, yyyy")}
            {q.lead ? ` · ${q.lead.reference}` : ""}
            {q.discountApprovedById ? " · discount approved" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" render={<a href={`/api/files/${pdfId}?download`} download />}>
            <Download data-icon="inline-start" /> PDF
          </Button>
          {manage && (q.status === "DRAFT" || q.status === "SENT") ? (
            <Button variant="outline" render={<Link href={`/engineering/quotations/new?revise=${q.id}`} />}>
              Revise
            </Button>
          ) : null}
          {q.status === "ACCEPTED" && can(user, "ops.manage") && !q.jobOrders.length ? (
            <Button render={<Link href={`/engineering/jobs/new?quotation=${q.id}`} />}>Create job order</Button>
          ) : null}
          {conv ? (
            <Button variant="ghost" render={<Link href={`/engineering/inbox?c=${conv.id}`} />}>
              Open conversation
            </Button>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <QuotationButtons id={q.id} status={q.status} canManage={manage} conversationHref={conv ? `/engineering/inbox?c=${conv.id}` : null} />
        {user.permissions.has("chat.use") ? <ShareToChat type="Quotation" id={q.id} label={`${q.number} · ${q.customer.name}`} chats={await chatsForShare(user.id)} /> : null}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Lines</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Unit price</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    {l.description}
                    {l.colorName ? ` (${l.colorName})` : ""}
                    {l.priceOverrideReason ? <span className="block text-xs text-muted-foreground">Price note: {l.priceOverrideReason}</span> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {Number(l.quantity)} {l.unit}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatPHP(l.unitPriceCentavos)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPHP(l.lineTotalCentavos)}</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell colSpan={3}>Subtotal</TableCell>
                <TableCell className="text-right tabular-nums">{formatPHP(q.subtotalCentavos)}</TableCell>
              </TableRow>
              {q.discountCentavos ? (
                <TableRow>
                  <TableCell colSpan={3}>Discount</TableCell>
                  <TableCell className="text-right tabular-nums">−{formatPHP(q.discountCentavos)}</TableCell>
                </TableRow>
              ) : null}
              <TableRow>
                <TableCell colSpan={3}>
                  VAT {q.vatRateBps / 100}% ({q.vatMode === "INCLUSIVE" ? "included" : "added"})
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatPHP(q.vatCentavos)}</TableCell>
              </TableRow>
              <TableRow className="font-semibold">
                <TableCell colSpan={3}>Total</TableCell>
                <TableCell className="text-right tabular-nums">{formatPHP(q.totalCentavos)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      {revisions.length || q.jobOrders.length ? (
        <Card>
          <CardHeader>
            <CardTitle>History</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {revisions.map((r) => (
              <p key={r.id}>
                <Link className="underline-offset-4 hover:underline" href={`/engineering/quotations/${r.id}`}>
                  {r.number}
                </Link>{" "}
                · {r.status.toLowerCase()}
              </p>
            ))}
            {q.jobOrders.map((j) => (
              <p key={j.id}>
                Job order{" "}
                <Link className="underline-offset-4 hover:underline" href={`/engineering/jobs/${j.id}`}>
                  {j.number}
                </Link>
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
