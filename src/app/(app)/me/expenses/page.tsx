import type { Metadata } from "next";

import { NotLinked } from "@/components/common/not-linked";
import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { ExpenseClaimForm } from "@/modules/accounting/components/forms";

export const metadata: Metadata = { title: "My expenses" };

export default async function MyExpensesPage() {
  const { user } = await requireUser({ permission: "me.expenses", path: "/me/expenses" });
  if (!user.employeeId) return <NotLinked title="My expenses" />;
  const claims = await db.expenseClaim.findMany({ where: { employeeId: user.employeeId }, orderBy: { createdAt: "desc" }, take: 50 });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My expenses</h1>
        <p className="text-sm text-muted-foreground">Claim what you spent for work. Attach the receipt; Admin approves and reimburses in cash or the next payroll.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>New claim</CardTitle>
        </CardHeader>
        <CardContent>
          <ExpenseClaimForm today={toManilaYmd()} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>My claims</CardTitle>
          <CardDescription>{claims.length ? `${claims.length} claim(s)` : "None yet."}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {claims.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span>
                  <span className="font-medium">{formatPHP(c.amountCentavos)}</span> · {c.category} · {c.description}
                  <span className="block text-xs text-muted-foreground">
                    {formatManila(c.date, "MMM d, yyyy")}
                    {c.decisionNote ? ` · ${c.decisionNote}` : ""}
                  </span>
                </span>
                <StatusBadge status={c.status} />
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
