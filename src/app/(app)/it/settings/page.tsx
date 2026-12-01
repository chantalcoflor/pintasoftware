import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { company } from "@/config/company";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, MANILA_TZ } from "@/lib/dates";
import { ItSetting } from "@/modules/it/components/it-client";

export const metadata: Metadata = { title: "System settings" };

export default async function ItSettingsPage() {
  await requireUser({ permission: "it.settings", path: "/it/settings" });
  const settings = await db.setting.findMany({ where: { key: { in: ["audit.retentionYears", "website.catalogWrite", "messaging.retentionDays", "assistant.enabled", "assistant.useClaude", "payroll.cutoffs", "leave.supervisorApproval", "payroll.engineMode"] } } });
  const get = (k: string, d: string) => String(settings.find((s) => s.key === k)?.value ?? d);
  const prompts = await db.assistantPrompt.findMany({ orderBy: { createdAt: "desc" }, take: 20, select: { id: true, prompt: true, createdAt: true, userId: true } });
  const askers = new Map((await db.user.findMany({ where: { id: { in: prompts.map((p) => p.userId) } }, select: { id: true, name: true, email: true } })).map((u) => [u.id, u.name ?? u.email]));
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
          <ItSetting k="audit.retentionYears" label="Keep audit logs for" value={get("audit.retentionYears", "5")} options={[["3", "3 years"], ["5", "5 years"], ["7", "7 years"], ["10", "10 years"]]} />
          <ItSetting k="messaging.retentionDays" label="Delete chat messages after" value={get("messaging.retentionDays", "0")} options={[["0", "Keep (no automatic deletion)"], ["365", "1 year"], ["730", "2 years"], ["1825", "5 years"]]} />
          <ItSetting k="assistant.enabled" label="Pinta assistant" value={get("assistant.enabled", "false")} options={[["false", "Off"], ["true", "On for roles with assistant.use"]]} />
          <ItSetting k="assistant.useClaude" label="Assistant wording by Claude (needs ANTHROPIC_API_KEY; never sends payroll or 201 data)" value={get("assistant.useClaude", "false")} options={[["false", "No: answers from Pinta only"], ["true", "Yes"]]} />
          <ItSetting k="website.catalogWrite" label="Let inventory mark website products unavailable" value={get("website.catalogWrite", "false")} options={[["false", "No (read-only catalog)"], ["true", "Yes (needs catalog:write on the API key)"]]} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Assistant log</CardTitle>
          <CardDescription>The last 20 questions asked (every prompt is kept). Payroll and 201 questions are answered inside Pinta only.</CardDescription>
        </CardHeader>
        <CardContent>
          {prompts.length ? (
            <ul className="divide-y text-sm">
              {prompts.map((p) => (
                <li key={p.id} className="py-1.5">
                  <span className="text-xs text-muted-foreground">
                    {formatManila(p.createdAt, "MMM d, h:mm a")} · {askers.get(p.userId) ?? "—"}
                  </span>
                  <span className="block break-words">{p.prompt}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No questions yet.</p>
          )}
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
