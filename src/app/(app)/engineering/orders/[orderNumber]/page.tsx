import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { isWebsiteApiConfigured } from "@/lib/env";
import { allowedOrderTransitions, canConfirmPayment, canSetDeliveryFee, type WebsiteOrderPayload } from "@/lib/integrations/website/contract";
import { formatPHP } from "@/lib/money";
import { OrderActions } from "@/modules/crm/components/order-actions";

export const metadata: Metadata = { title: "Website order" };

const human = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export default async function OrderPage({ params }: { params: Promise<{ orderNumber: string }> }) {
  const { orderNumber } = await params;
  const { user } = await requireUser({ permission: ["crm.view", "accounting.view"], path: `/engineering/orders/${orderNumber}` });
  const o = await db.websiteOrder.findUnique({ where: { orderNumber }, include: { customer: true } });
  if (!o) notFound();
  const snap = o.snapshot as unknown as WebsiteOrderPayload;
  const api = isWebsiteApiConfigured();
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link href="/engineering/orders" className="underline-offset-4 hover:underline">
            Website orders
          </Link>{" "}
          / {o.orderNumber}
        </p>
        <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
          {o.orderNumber} <StatusBadge status={o.status === "COMPLETED" ? "APPROVED" : o.status === "CANCELLED" || o.status === "REFUNDED" ? "CANCELLED" : "PENDING"} label={human(o.status)} />
        </h1>
        <p className="text-sm text-muted-foreground">
          {snap.customer.name} · {human(o.fulfillment)} · {human(o.paymentMethod)} · payment {human(o.paymentStatus).toLowerCase()} · placed {formatManila(o.placedAt, "MMM d, yyyy h:mm a")}
          {o.journalPostedAt ? " · posted to the ledger" : ""}
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardHeader>
            <CardTitle>Items</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {snap.items.map((i, k) => (
                  <TableRow key={k}>
                    <TableCell>
                      {i.productCode} {i.productName}
                      <span className="block text-xs text-muted-foreground">
                        {human(i.variantKind)}
                        {i.colorName ? ` · ${i.colorName}` : ""}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {i.quantity} {i.unit}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatPHP(i.unitPriceCentavos)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPHP(i.lineTotalCentavos)}</TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell colSpan={3}>Delivery</TableCell>
                  <TableCell className="text-right tabular-nums">{o.deliveryFeeCentavos === null ? "To be quoted" : formatPHP(o.deliveryFeeCentavos)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell colSpan={3}>VAT ({o.vatMode === "INCLUSIVE" ? "included" : "added"}, {o.vatRateBps / 100}%)</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPHP(o.vatCentavos)}</TableCell>
                </TableRow>
                <TableRow className="font-semibold">
                  <TableCell colSpan={3}>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPHP(o.totalCentavos)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Actions</CardTitle>
              <CardDescription>{api ? "Changes go to the website, which emails the customer." : "[CONFIRM] Connect the website API to act on orders from Pinta."}</CardDescription>
            </CardHeader>
            <CardContent>
              {api ? (
                <OrderActions
                  orderNumber={o.orderNumber}
                  next={allowedOrderTransitions(o.status, o.fulfillment)}
                  canPay={canConfirmPayment(o)}
                  canFee={canSetDeliveryFee(o)}
                  canManage={can(user, "crm.manage")}
                  canConfirmPayment={can(user, "crm.manage") || can(user, "accounting.manage")}
                />
              ) : (
                <p className="text-sm text-muted-foreground">Read only.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Customer</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="font-medium">{snap.customer.name}</p>
              {snap.customer.company ? <p>{snap.customer.company}</p> : null}
              {snap.customer.phone ? <p>{snap.customer.phone}</p> : null}
              {snap.customer.email ? <p>{snap.customer.email}</p> : null}
              {snap.delivery ? <p className="text-muted-foreground">{[snap.delivery.street, snap.delivery.city?.name, snap.delivery.province?.name].filter(Boolean).join(", ")}</p> : null}
              {snap.notes?.customer ? <p className="text-muted-foreground">“{snap.notes.customer}”</p> : null}
            </CardContent>
          </Card>
          {snap.uploads?.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Files</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1 text-sm">
                  {snap.uploads.map((u) => (
                    <li key={u.id}>
                      <a className="underline underline-offset-2" href={`/api/website/uploads/${u.id}`} target="_blank" rel="noreferrer">
                        {u.kind === "PROOF_OF_PAYMENT" ? "Proof of payment" : human(u.kind)} {u.originalName ? `(${u.originalName})` : ""}
                      </a>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
