import { ChartColumn } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { reportsFor } from "@/modules/reports/registry";
import { GROUP_LABEL, type ReportGroup } from "@/modules/reports/types";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsHub() {
  const { user } = await requireUser({ permission: "reports.view", path: "/reports" });
  const list = reportsFor(user);
  const groups = (Object.keys(GROUP_LABEL) as ReportGroup[]).filter((g) => list.some((r) => r.group === g));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
        <p className="text-sm text-muted-foreground">Pick a report, set the dates, export to Excel or have it e-mailed every Monday. You see the reports your role allows.</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        {groups.map((g) => (
          <Card key={g}>
            <CardHeader>
              <CardTitle>{GROUP_LABEL[g]}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {list
                  .filter((r) => r.group === g)
                  .map((r) => (
                    <li key={r.key}>
                      <Link href={`/reports/${r.key}`} className="flex min-h-11 items-start gap-3 py-2 hover:bg-muted/50">
                        <ChartColumn className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span>
                          <span className="font-medium">{r.title}</span>
                          <span className="block text-xs text-muted-foreground">{r.description}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
