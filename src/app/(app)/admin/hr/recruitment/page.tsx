import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { OpeningForm } from "@/modules/hr/components/recruitment-client";

export const metadata: Metadata = { title: "Recruitment" };

export default async function RecruitmentPage() {
  await requireUser({ permission: "recruitment.manage", path: "/admin/hr/recruitment" });
  const [openings, departments] = await Promise.all([
    db.jobOpening.findMany({ orderBy: [{ isOpen: "desc" }, { createdAt: "desc" }], include: { department: { select: { name: true } }, applicants: { where: { deletedAt: null }, select: { stage: true } } } }),
    db.department.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Recruitment</h1>
        <p className="text-sm text-muted-foreground">
          Open positions and their applicants. Open positions appear on the public{" "}
          <Link href="/careers" className="underline underline-offset-4">
            careers page
          </Link>
          .
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Openings</CardTitle>
        </CardHeader>
        <CardContent>
          {openings.length ? (
            <ul className="divide-y">
              {openings.map((o) => {
                const active = o.applicants.filter((a) => a.stage !== "HIRED" && a.stage !== "REJECTED").length;
                return (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <Link href={`/admin/hr/recruitment/${o.id}`} className="min-h-11 font-medium hover:underline">
                      {o.title}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {o.department?.name ?? "No department"} · {active} in the pipeline · {o.applicants.filter((a) => a.stage === "HIRED").length} hired
                      </span>
                    </Link>
                    <StatusBadge status={o.isOpen ? "APPROVED" : "CLOSED"} label={o.isOpen ? "Open" : "Closed"} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No openings yet.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Post an opening</CardTitle>
          <CardDescription>It shows on the careers page right away; close it when filled.</CardDescription>
        </CardHeader>
        <CardContent>
          <OpeningForm departments={departments} />
        </CardContent>
      </Card>
    </div>
  );
}
