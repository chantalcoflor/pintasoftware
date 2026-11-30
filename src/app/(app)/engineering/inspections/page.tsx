import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { ScheduleInspection } from "@/modules/ops/components/engineering-client";

export const metadata: Metadata = { title: "Site inspections" };

const TONE: Record<string, string> = { TENTATIVE: "PENDING", SCHEDULED: "COMPUTED", DONE: "APPROVED", CANCELLED: "CANCELLED" };

export default async function InspectionsPage() {
  const { user } = await requireUser({ permission: ["ops.view", "crm.view"], path: "/engineering/inspections" });
  const [rows, customers, engineers] = await Promise.all([
    db.siteInspection.findMany({ orderBy: [{ scheduledAt: { sort: "desc", nulls: "first" } }], take: 200, include: { customer: { select: { name: true } }, engineer: { select: { name: true } }, lead: { select: { reference: true } } } }),
    db.customer.findMany({ where: { deletedAt: null, mergedIntoId: null }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }),
    db.user.findMany({ where: { isActive: true, roleKey: "ENGINEERING" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Site inspections</h1>
        <p className="text-sm text-muted-foreground">From website inspection requests or booked here. Each one is on the company calendar; the report PDF goes to the customer from the inbox.</p>
      </div>
      {can(user, "ops.manage") && customers.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Schedule an inspection</CardTitle>
          </CardHeader>
          <CardContent>
            <ScheduleInspection customers={customers} engineers={engineers} today={toManilaYmd()} />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>{rows.length} inspection(s)</CardTitle>
          <CardDescription>Tentative ones came from the website and need a confirmed date.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>No.</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Site</TableHead>
                <TableHead>When</TableHead>
                <TableHead>Engineer</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">
                    <Link className="underline-offset-4 hover:underline" href={`/engineering/inspections/${r.id}`}>
                      {r.number}
                    </Link>
                    {r.lead ? <span className="block text-xs text-muted-foreground">{r.lead.reference}</span> : null}
                  </TableCell>
                  <TableCell>{r.customer.name}</TableCell>
                  <TableCell className="max-w-56 truncate">{r.address}</TableCell>
                  <TableCell>{r.scheduledAt ? formatManila(r.scheduledAt, "MMM d, h:mm a") : "—"}</TableCell>
                  <TableCell>{r.engineer?.name ?? "—"}</TableCell>
                  <TableCell>
                    <StatusBadge status={TONE[r.status] ?? r.status} label={r.status.charAt(0) + r.status.slice(1).toLowerCase()} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
