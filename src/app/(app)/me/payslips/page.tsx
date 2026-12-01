import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { NotLinked } from "@/components/common/not-linked";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { bir2316Available } from "@/modules/me/annual";
import { PrivateDownload } from "@/modules/me/components/me-client";
import { yearTotals } from "@/modules/me/queries";
import { myPayslips, periodLabel } from "@/modules/payroll/queries";

export const metadata: Metadata = { title: "Payslips" };

export default async function MyPayslipsPage() {
  const { user } = await requireUser({ permission: "me.payslips", path: "/me/payslips" });
  const t = await getTranslations("payslips");
  if (!user.employeeId) return <NotLinked title={t("title")} />;
  const today = toManilaYmd();
  const year = Number(today.slice(0, 4));
  const [slips, ytd] = await Promise.all([myPayslips(user.employeeId), yearTotals(user.employeeId, year)]);
  const years = [year, year - 1].filter((y) => bir2316Available(y, today));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      {ytd.slips ? (
        <Card size="sm">
          <CardHeader>
            <CardTitle>
              {t("ytd")} ({year})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {(
                [
                  [t("gross"), ytd.gross],
                  [t("contributions"), ytd.contributions],
                  [t("tax"), ytd.tax],
                  [t("net"), ytd.net],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="font-semibold tabular-nums">{formatPHP(v)}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      ) : null}
      {slips.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {slips.map((s) => (
            <li key={s.id}>
              <Card>
                <CardContent className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{s.run.period.code}</p>
                    <p className="text-xs text-muted-foreground">
                      {periodLabel(s.run.period.code)} · {t("paid", { date: formatManila(s.run.period.payDate, "MMM d") })}
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">{formatPHP(s.netCentavos)}</p>
                  </div>
                  <PrivateDownload href={`/api/payroll/payslips/${s.id}/pdf`} label={`Download payslip ${s.run.period.code}`}>
                    PDF
                  </PrivateDownload>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">{t("none")}</p>
          </CardContent>
        </Card>
      )}
      <Card size="sm">
        <CardHeader>
          <CardTitle>BIR 2316</CardTitle>
          <CardDescription>{t("bir2316Hint")}</CardDescription>
        </CardHeader>
        {years.length ? (
          <CardContent className="flex flex-wrap gap-2">
            {years.map((y) => (
              <PrivateDownload key={y} href={`/api/me/bir-2316?year=${y}`} label={t("bir2316", { year: y })}>
                {t("bir2316", { year: y })}
              </PrivateDownload>
            ))}
          </CardContent>
        ) : null}
      </Card>
    </div>
  );
}
