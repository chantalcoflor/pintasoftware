import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { ReviewEditor } from "@/modules/people/components/people-client";
import type { KpiScore } from "@/modules/people/kpi";
import { kpiHints } from "@/modules/people/queries";

export const metadata: Metadata = { title: "Review" };

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireUser({ permission: "hr.manage", path: `/admin/hr/performance/${id}` });
  const r = await db.performanceReview.findUnique({ where: { id }, include: { employee: { include: { position: true } } } });
  if (!r) notFound();
  const year = Number(/\d{4}/.exec(r.cycle)?.[0]) || new Date().getFullYear();
  const hints = await kpiHints(r.employeeId, year);
  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs text-muted-foreground">
          <Link href={`/admin/hr/performance?cycle=${encodeURIComponent(r.cycle)}`} className="hover:underline">
            Performance · {r.cycle}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {r.employee.firstName} {r.employee.lastName}
        </h1>
        <p className="text-sm text-muted-foreground">
          {r.employee.position?.title ?? "—"}
          {r.completedAt ? ` · completed ${formatManila(r.completedAt)}` : ""}
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Review</CardTitle>
          </CardHeader>
          <CardContent>
            <ReviewEditor id={r.id} initial={(r.kpis as KpiScore[] | null) ?? []} managerReview={r.managerReview ?? ""} rating={r.rating} completed={Boolean(r.completedAt)} hints={hints} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Self-review</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm whitespace-pre-line">{r.selfReview || "Not written yet."}</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
