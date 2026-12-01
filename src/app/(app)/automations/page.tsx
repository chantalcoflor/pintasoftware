import type { Metadata } from "next";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { ACTION_LABEL, delayLabel, eventDef, OP_LABEL, type Action, type Condition } from "@/modules/automations/catalog";
import { RuleEditor, RuleRow, RunNow } from "@/modules/automations/components/rule-editor";
import { ensureDefaultRules } from "@/modules/automations/service";

export const metadata: Metadata = { title: "Automations" };

function summary(r: { event: string; delayMinutes: number; conditions: unknown; actions: unknown }) {
  const ev = eventDef(r.event);
  const conds = (r.conditions as Condition[]).map((c) => `${ev?.fields.find((f) => f.key === c.field)?.label.toLowerCase() ?? c.field} ${OP_LABEL[c.op]} ${c.value}`);
  const acts = (r.actions as Action[]).map((a) => ACTION_LABEL[a.type].toLowerCase());
  return `When ${ev?.label.toLowerCase() ?? r.event}, ${delayLabel(r.delayMinutes)}${conds.length ? `, if ${conds.join(" and ")}` : ""}: ${acts.join(", ")}.`;
}

const STATUS: Record<string, string> = { DONE: "APPROVED", PENDING: "PENDING", SKIPPED: "DRAFT", FAILED: "REJECTED" };

export default async function AutomationsPage() {
  await requireUser({ permission: "automations.manage", path: "/automations" });
  await ensureDefaultRules();
  const [rules, runs, users] = await Promise.all([
    db.automationRule.findMany({ orderBy: [{ key: "asc" }, { createdAt: "asc" }] }),
    db.automationRun.findMany({ orderBy: { updatedAt: "desc" }, take: 40, include: { rule: { select: { name: true } } } }),
    db.user.findMany({ where: { isActive: true, roleKey: { in: ["ADMIN", "ENGINEERING"] } }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
  ]);
  const people = users.map((u) => ({ id: u.id, name: u.name ?? u.email }));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Automations</h1>
          <p className="text-sm text-muted-foreground">When something happens, Pinta can remind people, create tasks, or message the customer for you. No code needed.</p>
        </div>
        <RunNow />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Rules</CardTitle>
          <CardDescription>The first five are CPPMI&apos;s defaults; edit or turn them off as you like.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {rules.map((r) => (
              <RuleRow key={r.id} rule={{ id: r.id, name: r.name, event: r.event, delayMinutes: r.delayMinutes, isActive: r.isActive, conditions: r.conditions as unknown as Condition[], actions: r.actions as unknown as Action[] }} users={people} summary={summary(r)} />
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>New rule</CardTitle>
        </CardHeader>
        <CardContent>
          <RuleEditor users={people} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>Each rule fires once per record. Waiting runs check their conditions again when they come due.</CardDescription>
        </CardHeader>
        <CardContent>
          {runs.length ? (
            <ul className="divide-y text-sm">
              {runs.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="font-medium">{r.rule.name}</span>
                    <span className="block text-xs break-words text-muted-foreground">
                      {r.subjectType} · {r.status === "PENDING" ? `due ${formatManila(r.dueAt, "MMM d, h:mm a")}` : `${formatManila(r.ranAt ?? r.updatedAt, "MMM d, h:mm a")} · ${r.result ?? ""}`}
                    </span>
                  </span>
                  <StatusBadge status={STATUS[r.status] ?? "DRAFT"} label={r.status.toLowerCase()} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing has run yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
