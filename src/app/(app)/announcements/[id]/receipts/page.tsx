import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { StatusBadge } from "@/components/common/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { formatManila } from "@/lib/dates";
import { ReminderButton } from "@/modules/announcements/components/reminder-button";
import { receiptReport } from "@/modules/announcements/queries";

export const metadata: Metadata = { title: "Read receipts" };

const when = (d: Date | null) => (d ? formatManila(d, "MMM d · h:mm a") : "—");

export default async function ReceiptsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requireUser({ path: `/announcements/${id}/receipts` });
  const report = await receiptReport(id);
  if (!report) notFound();
  const a = report.announcement;
  if (!(can(user, "announcements.postAll") || a.createdById === user.id))
    redirect(`/announcements/${id}?denied=1`);
  const pending = a.requiresAcknowledgement
    ? report.total - report.acknowledged
    : report.total - report.read;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          href={`/announcements/${id}`}
          className="text-sm text-muted-foreground hover:underline"
        >
          ← {a.title}
        </Link>
        <h1 className="mt-1 text-3xl font-bold">Read receipts</h1>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["Audience", report.total],
          ["Read", report.read],
          [
            a.requiresAcknowledgement ? "Acknowledged" : "Not read yet",
            a.requiresAcknowledgement ? report.acknowledged : report.total - report.read,
          ],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl border bg-card p-4">
            <div className="text-sm text-muted-foreground">{label}</div>
            <div className="text-2xl font-bold tabular-nums">{value}</div>
          </div>
        ))}
      </div>
      <div className="flex justify-end">
        <ReminderButton id={id} pending={pending} />
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Department</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Read</TableHead>
              {a.requiresAcknowledgement ? <TableHead>Acknowledged</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.rows.map((r) => (
              <TableRow key={r.userId}>
                <TableCell className="font-medium">{r.name}</TableCell>
                <TableCell>{r.department}</TableCell>
                <TableCell>
                  {r.acknowledgedAt ? (
                    <StatusBadge status="ACK" tone="success" label="Acknowledged" />
                  ) : r.readAt ? (
                    <StatusBadge status="READ" tone="info" label="Read" />
                  ) : (
                    <StatusBadge status="PENDING" label="Not yet" />
                  )}
                </TableCell>
                <TableCell className="tabular-nums">{when(r.readAt)}</TableCell>
                {a.requiresAcknowledgement ? (
                  <TableCell className="tabular-nums">{when(r.acknowledgedAt)}</TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
