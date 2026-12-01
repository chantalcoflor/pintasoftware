import type { Metadata } from "next";

import { NotLinked } from "@/components/common/not-linked";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { SelfReviewForm } from "@/modules/people/components/people-client";
import type { KpiScore } from "@/modules/people/kpi";

export const metadata: Metadata = { title: "My review" };

export default async function MyReviewPage() {
  const { user } = await requireUser({ path: "/me/review" });
  if (!user.employeeId) return <NotLinked title="My review" />;
  const reviews = await db.performanceReview.findMany({ where: { employeeId: user.employeeId }, orderBy: { createdAt: "desc" }, take: 5 });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My review</h1>
        <p className="text-sm text-muted-foreground">Write your self-review before HR completes the review.</p>
      </div>
      {reviews.length ? (
        reviews.map((r) => (
          <Card key={r.id}>
            <CardHeader>
              <CardTitle>
                {r.cycle}
                {r.completedAt && r.rating ? ` · rated ${r.rating}/5` : ""}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {r.completedAt ? (
                <>
                  <ul className="text-sm">
                    {((r.kpis as KpiScore[] | null) ?? []).map((k) => (
                      <li key={k.key}>
                        {k.label}: {k.actual ?? "—"} {k.unit} (target {k.target}){k.rating ? ` · ${k.rating}/5` : ""}
                      </li>
                    ))}
                  </ul>
                  {r.managerReview ? <p className="text-sm whitespace-pre-line">{r.managerReview}</p> : null}
                </>
              ) : (
                <SelfReviewForm id={r.id} initial={r.selfReview ?? ""} />
              )}
            </CardContent>
          </Card>
        ))
      ) : (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">No review is open for you right now.</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
