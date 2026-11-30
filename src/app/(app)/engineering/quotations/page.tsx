import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { formatPHP } from "@/lib/money";

export const metadata: Metadata = { title: "Quotations" };

const TONE: Record<string, string> = { DRAFT: "DRAFT", SENT: "PENDING", ACCEPTED: "APPROVED", REJECTED: "REJECTED", EXPIRED: "CANCELLED" };

export default async function QuotationsPage() {
  const { user } = await requireUser({ permission: "crm.view", path: "/engineering/quotations" });
  const rows = await db.quotation.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { customer: { select: { name: true } } } });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Quotations</h1>
          <p className="text-sm text-muted-foreground">Products from the website catalog plus service lines. Accepting one wins the lead and tells the website.</p>
        </div>
        {can(user, "crm.manage") ? (
          <Button render={<Link href="/engineering/quotations/new" />}>
            <Plus data-icon="inline-start" /> New quotation
          </Button>
        ) : null}
      </div>
      <Card>
        <CardContent className="pt-6">
          {rows.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>No.</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Issued</TableHead>
                  <TableHead>Valid until</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((q) => (
                  <TableRow key={q.id}>
                    <TableCell className="font-medium">
                      <Link className="underline-offset-4 hover:underline" href={`/engineering/quotations/${q.id}`}>
                        {q.number}
                      </Link>
                    </TableCell>
                    <TableCell>{q.customer.name}</TableCell>
                    <TableCell>{formatManila(q.issueDate, "MMM d, yyyy")}</TableCell>
                    <TableCell>{formatManila(q.validUntil, "MMM d, yyyy")}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPHP(q.totalCentavos)}</TableCell>
                    <TableCell>
                      <StatusBadge status={TONE[q.status] ?? q.status} label={q.status.charAt(0) + q.status.slice(1).toLowerCase()} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">No quotations yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
