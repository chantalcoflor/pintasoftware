import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { isWebsiteApiConfigured } from "@/lib/env";
import { formatPHP } from "@/lib/money";

export const metadata: Metadata = { title: "Website orders" };

const human = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ pay?: string }> }) {
  await requireUser({ permission: ["crm.view", "accounting.view"], path: "/engineering/orders" });
  const { pay } = await searchParams;
  const orders = await db.websiteOrder.findMany({
    where: pay === "verify" ? { paymentStatus: "AWAITING_VERIFICATION" } : {},
    orderBy: { placedAt: "desc" },
    take: 200,
    include: { customer: { select: { name: true } } },
  });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Website orders</h1>
        <p className="text-sm text-muted-foreground">
          Orders from coverall.ph, kept in sync by webhooks and a 15-minute check. {isWebsiteApiConfigured() ? "" : "[CONFIRM] The website API key isn't set yet, so actions are disabled."}
        </p>
      </div>
      <div className="flex gap-2 text-sm">
        <Link href="?" aria-current={pay ? undefined : "page"} className="min-h-9 rounded-full border px-3 py-1.5 aria-[current=page]:border-primary aria-[current=page]:bg-primary/10">
          All
        </Link>
        <Link href="?pay=verify" aria-current={pay === "verify" ? "page" : undefined} className="min-h-9 rounded-full border px-3 py-1.5 aria-[current=page]:border-primary aria-[current=page]:bg-primary/10">
          Payments to verify
        </Link>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{orders.length} order(s)</CardTitle>
          <CardDescription>Newest first.</CardDescription>
        </CardHeader>
        <CardContent>
          {orders.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Placed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell className="font-medium">
                      <Link className="underline-offset-4 hover:underline" href={`/engineering/orders/${o.orderNumber}`}>
                        {o.orderNumber}
                      </Link>
                    </TableCell>
                    <TableCell>{o.customer?.name ?? "—"}</TableCell>
                    <TableCell>{human(o.status)}</TableCell>
                    <TableCell>
                      <StatusBadge status={o.paymentStatus === "PAID" ? "PAID" : o.paymentStatus === "AWAITING_VERIFICATION" ? "PENDING" : o.paymentStatus === "FAILED" ? "FAILED" : "DRAFT"} label={human(o.paymentStatus)} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatPHP(o.totalCentavos)}</TableCell>
                    <TableCell>{formatManila(o.placedAt, "MMM d, h:mm a")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">No orders yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
