import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { company } from "@/config/company";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { MANILA_TZ } from "@/lib/dates";
import { ItSetting } from "@/modules/it/components/it-client";

export const metadata: Metadata = { title: "System settings" };

export default async function ItSettingsPage() {
  await requireUser({ permission: "it.settings", path: "/it/settings" });
  const settings = await db.setting.findMany({ where: { key: { in: ["audit.retentionYears", "website.catalogWrite", "messaging.retentionDays", "payroll.cutoffs", "leave.supervisorApproval", "payroll.engineMode"] } } });
  const get = (k: string, d: string) => String(settings.find((s) => s.key === k)?.value ?? d);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">System settings</h1>
        <p className="text-sm text-muted-foreground">Company facts come from the website&apos;s configuration; leave and payroll settings belong to Admin and are read-only here.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>IT settings</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <ItSetting k="audit.retentionYears" label="Keep audit logs for [CONFIRM 5 years]" value={get("audit.retentionYears", "5")} options={[["3", "3 years"], ["5", "5 years"], ["7", "7 years"], ["10", "10 years"]]} />
          <ItSetting k="website.catalogWrite" label="Let inventory mark website products unavailable" value={get("website.catalogWrite", "false")} options={[["false", "No (read-only catalog)"], ["true", "Yes (needs catalog:write on the API key)"]]} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Company profile</CardTitle>
          <CardDescription>From the website&apos;s src/config/site.ts (src/config/company.ts here). Change it in both places together.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            {(
              [
                ["Legal name", company.legalName],
                ["Address", company.address.full],
                ["Landlines", company.contact.landlines.join(", ")],
                ["Mobiles", company.contact.mobiles.join(", ")],
                ["Email", company.contact.email],
                ["Office hours", company.hours.display],
                ["Time zone", MANILA_TZ],
                ["TIN / SSS employer no.", `${company.government.tin} / ${company.government.sssEmployerNo}`],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Owned by Admin (read-only)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          <p>Payroll cut-offs: {get("payroll.cutoffs", "{}")}</p>
          <p>Payroll method for new runs: {get("payroll.engineMode", "COMPLIANT").toLowerCase()}</p>
          <p>Leave needs supervisor approval first: {get("leave.supervisorApproval", "false") === "true" ? "yes" : "no"}</p>
          <p className="text-muted-foreground">
            Change these in{" "}
            <Link href="/admin/payroll/settings" className="underline underline-offset-2">
              Payroll settings
            </Link>{" "}
            (Admin).
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
