import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { NotLinked } from "@/components/common/not-linked";
import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { CancelRequest, CashAdvanceForm, CoeForm } from "@/modules/me/components/me-client";

export const metadata: Metadata = { title: "Requests" };

export default async function MyRequestsPage() {
  const { user } = await requireUser({ path: "/me/requests" });
  const t = await getTranslations("requests");
  if (!user.employeeId) return <NotLinked title={t("title")} />;
  const mine = await db.selfServiceRequest.findMany({ where: { employeeId: user.employeeId }, orderBy: { createdAt: "desc" }, take: 30 });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("coe")}</CardTitle>
          </CardHeader>
          <CardContent>
            <CoeForm />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("cash")}</CardTitle>
          </CardHeader>
          <CardContent>
            <CashAdvanceForm />
          </CardContent>
        </Card>
      </div>
      {user.permissions.has("me.attendance") ? (
        <Card size="sm">
          <CardHeader>
            <CardTitle>{t("time")}</CardTitle>
            <CardDescription>
              <Link href="/me/attendance" className="font-medium text-orange-700 underline underline-offset-4 dark:text-orange-400">
                {t("timeLink")}
              </Link>
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>{t("mine")}</CardTitle>
        </CardHeader>
        <CardContent>
          {mine.length ? (
            <ul className="divide-y">
              {mine.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium">{r.kind === "COE" ? t("coe") : `${t("cash")} · ${formatPHP(r.amountCentavos ?? 0)} / ${r.instalments ?? 1}`}</span>
                    <span className="block text-xs break-words text-muted-foreground">
                      {formatManila(r.createdAt, "MMM d, yyyy")} · {r.purpose}
                      {r.decisionNote ? ` · ${r.decisionNote}` : ""}
                    </span>
                    {r.kind === "COE" && r.status === "APPROVED" && r.resultId ? (
                      <a className="text-xs font-medium underline underline-offset-2" href={`/api/files/${r.resultId}?download`}>
                        Download COE
                      </a>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-2">
                    <StatusBadge status={r.status} />
                    {r.status === "PENDING" ? <CancelRequest id={r.id} /> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("none")}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
