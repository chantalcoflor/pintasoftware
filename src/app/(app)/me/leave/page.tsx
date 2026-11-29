import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { LeaveBalancesCard } from "@/modules/dashboard/components/widgets";
import { CancelLeaveButton } from "@/modules/leave/components/cancel-leave-button";

export const metadata: Metadata = { title: "My leave" };

export default async function MyLeavePage() {
  const { user } = await requireUser({ permission: "me.leave", path: "/me/leave" });
  const requests = user.employeeId
    ? await db.leaveRequest.findMany({
        where: { employeeId: user.employeeId },
        orderBy: { startDate: "desc" },
        take: 50,
        include: { leaveType: { select: { name: true } } },
      })
    : [];
  const today = toManilaYmd();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">My leave</h1>
          <p className="text-muted-foreground text-sm">Balances for {today.slice(0, 4)} and every request you&apos;ve filed.</p>
        </div>
        <Button render={<Link href="/me/leave/new" />}>
          <Plus data-icon="inline-start" /> File leave
        </Button>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <LeaveBalancesCard employeeId={user.employeeId} showFileButton={false} />
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>My requests</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {requests.length === 0 ? (
              <p className="text-muted-foreground text-sm">No leave filed yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Type</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead className="text-right">Days</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {requests.map((r) => {
                    const s = r.startDate.toISOString().slice(0, 10);
                    const e = r.endDate.toISOString().slice(0, 10);
                    return (
                      <TableRow key={r.id}>
                        <TableCell>{r.leaveType.name}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          {formatManila(s, "MMM d")}
                          {e !== s ? ` – ${formatManila(e, "MMM d")}` : ""}
                          {r.halfDay ? ` (${r.halfDay})` : ""}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{Number(r.days)}</TableCell>
                        <TableCell>
                          <StatusBadge status={r.status} />
                          {r.decisionNote ? <p className="text-muted-foreground mt-1 text-xs">{r.decisionNote}</p> : null}
                        </TableCell>
                        <TableCell className="text-right">
                          {["PENDING", "SUPERVISOR_APPROVED"].includes(r.status) ? <CancelLeaveButton leaveId={r.id} /> : null}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
