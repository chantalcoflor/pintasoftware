import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { CannedForm, DeleteButton, InboxSetting, RuleForm } from "@/modules/inbox/components/settings-client";
import { agents as listAgents } from "@/modules/inbox/queries";

export const metadata: Metadata = { title: "Inbox settings" };

const TYPE_LABEL: Record<string, string> = { SITE_INSPECTION: "Site inspection", QUOTATION: "Quotation", DEALER_APPLICATION: "Agent application", CONTACT: "Contact" };

export default async function InboxSettingsPage() {
  const { user } = await requireUser({ permission: "inbox.view", path: "/engineering/inbox/settings" });
  const [canned, rules, agents, settings] = await Promise.all([
    db.cannedReply.findMany({ orderBy: { title: "asc" } }),
    db.assignmentRule.findMany({ orderBy: { sortOrder: "asc" } }),
    listAgents(),
    db.setting.findMany({ where: { key: { in: ["inbox.firstResponseMinutes", "inbox.autoAcknowledge"] } } }),
  ]);
  const get = (k: string, d: string) => String(settings.find((s) => s.key === k)?.value ?? d);
  const name = new Map(agents.map((a) => [a.id, a.name]));
  const manage = can(user, "crm.manage");

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link href="/engineering/inbox" className="underline-offset-4 hover:underline">
            Inbox
          </Link>{" "}
          / Settings
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">Inbox settings</h1>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Response time</CardTitle>
          <CardDescription>Counted in office hours (Monday to Saturday, 7:00 AM – 4:00 PM). Overdue conversations are flagged and escalated.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {manage ? (
            <>
              <InboxSetting
                settingKey="inbox.firstResponseMinutes"
                label="First response due within [CONFIRM]"
                value={get("inbox.firstResponseMinutes", "60")}
                options={[
                  ["30", "30 minutes"],
                  ["60", "1 business hour"],
                  ["120", "2 business hours"],
                  ["240", "4 business hours"],
                  ["540", "1 business day"],
                ]}
              />
              <InboxSetting
                settingKey="inbox.autoAcknowledge"
                label="Outside office hours"
                value={get("inbox.autoAcknowledge", "true")}
                options={[
                  ["true", "Auto-reply with our office hours"],
                  ["false", "Don't auto-reply"],
                ]}
              />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Only CRM managers can change these.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Assignment rules</CardTitle>
          <CardDescription>Checked in order: lead type, then province, then round-robin. Without rules, new conversations rotate among Engineering.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {rules.length ? (
            <ul className="divide-y rounded-lg border text-sm">
              {rules.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span>
                    {r.kind === "LEAD_TYPE" ? TYPE_LABEL[r.matchValue ?? ""] ?? r.matchValue : r.kind === "PROVINCE" ? `Province ${r.matchValue}` : "Everything else"} →{" "}
                    {r.userIds.map((u) => name.get(u) ?? "former user").join(", ")}
                  </span>
                  {manage ? <DeleteButton kind="rule" id={r.id} label="rule" /> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No rules yet.</p>
          )}
          {manage ? <RuleForm agents={agents} /> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Canned replies</CardTitle>
          <CardDescription>Insert them from the composer; variables fill in from the conversation.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {canned.length ? (
            <ul className="divide-y rounded-lg border text-sm">
              {canned.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-2 px-3 py-2">
                  <span>
                    <span className="font-medium">{c.title}</span>
                    {c.channel ? <span className="text-xs text-muted-foreground"> · {c.channel.toLowerCase()}</span> : null}
                    <span className="block text-xs whitespace-pre-wrap text-muted-foreground">{c.body}</span>
                  </span>
                  <DeleteButton kind="canned" id={c.id} label={c.title} />
                </li>
              ))}
            </ul>
          ) : null}
          {can(user, "inbox.reply") ? <CannedForm /> : null}
        </CardContent>
      </Card>
    </div>
  );
}
