import { Download } from "lucide-react";
import type { Metadata } from "next";

import { NotLinked } from "@/components/common/not-linked";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { formatManila } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { myPayslips, periodLabel } from "@/modules/payroll/queries";

export const metadata: Metadata = { title: "Payslips" };

export default async function MyPayslipsPage() {
  const { user } = await requireUser({ permission: "me.payslips", path: "/me/payslips" });
  if (!user.employeeId) return <NotLinked title="Payslips" />;
  const slips = await myPayslips(user.employeeId);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Payslips</h1>
        <p className="text-sm text-muted-foreground">Your payslips appear here once payroll is marked paid.</p>
      </div>
      {slips.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {slips.map((s) => (
            <li key={s.id}>
              <Card>
                <CardContent className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{s.run.period.code}</p>
                    <p className="text-xs text-muted-foreground">
                      {periodLabel(s.run.period.code)} · paid {formatManila(s.run.period.payDate, "MMM d")}
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">{formatPHP(s.netCentavos)}</p>
                  </div>
                  <a
                    href={`/api/payroll/payslips/${s.id}/pdf`}
                    download
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    aria-label={`Download payslip ${s.run.period.code}`}
                  >
                    <Download className="size-4" aria-hidden /> PDF
                  </a>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">No payslips yet.</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
