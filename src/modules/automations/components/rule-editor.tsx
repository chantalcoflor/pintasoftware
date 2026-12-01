"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { deleteRuleAction, runNowAction, saveRuleAction, toggleRuleAction } from "../actions";
import { ACTION_LABEL, ACTION_TYPES, EVENTS, OP_LABEL, OPS, type Action, type ActionType, type Condition } from "../catalog";

const field = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9";
const lbl = "block space-y-1.5 text-sm font-medium";

export interface RuleInput {
  id?: string;
  name: string;
  event: string;
  delayMinutes: number;
  isActive: boolean;
  conditions: Condition[];
  actions: Action[];
}

const RECIPIENTS: Array<[string, string]> = [
  ["owner", "The owner (lead owner, engineer or supervisor)"],
  ["employee", "The employee concerned"],
  ["role:ADMIN", "Everyone in Admin (HR)"],
  ["role:ENGINEERING", "Everyone in Engineering"],
  ["role:IT_ADMIN", "Everyone in IT"],
];

export function RuleEditor({ initial, users, onDone }: { initial?: RuleInput; users: Array<{ id: string; name: string }>; onDone?: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [r, setR] = useState<RuleInput>(initial ?? { name: "", event: EVENTS[0]!.key, delayMinutes: 0, isActive: true, conditions: [], actions: [{ type: "notify", to: "owner", title: "", body: "" }] });
  const ev = EVENTS.find((e) => e.key === r.event)!;
  const [delayN, setDelayN] = useState(r.delayMinutes % 1440 === 0 ? r.delayMinutes / 1440 : Math.round(r.delayMinutes / 60));
  const [delayU, setDelayU] = useState<"days" | "hours">(r.delayMinutes % 1440 === 0 ? "days" : "hours");
  const setCond = (i: number, c: Partial<Condition>) => setR({ ...r, conditions: r.conditions.map((x, j) => (j === i ? { ...x, ...c } : x)) });
  const setAct = (i: number, a: Partial<Action>) => setR({ ...r, actions: r.actions.map((x, j) => (j === i ? { ...x, ...a } : x)) });
  const placeholders = ev.fields.map((f) => `{{${f.key}}}`).join(" ");

  return (
    <form
      className="space-y-4"
      aria-label={initial?.id ? `Edit ${initial.name}` : "New automation"}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await saveRuleAction({ ...r, delayMinutes: delayN * (delayU === "days" ? 1440 : 60) });
          if (res.ok) {
            toast.success(res.message);
            if (!initial?.id) setR({ name: "", event: EVENTS[0]!.key, delayMinutes: 0, isActive: true, conditions: [], actions: [{ type: "notify", to: "owner", title: "", body: "" }] });
            onDone?.();
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[2fr_1.5fr_1fr]">
        <label className={lbl}>
          Rule name
          <input className={field} value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} required />
        </label>
        <label className={lbl}>
          When
          <select className={field} value={r.event} onChange={(e) => setR({ ...r, event: e.target.value, conditions: [] })}>
            {EVENTS.map((e) => (
              <option key={e.key} value={e.key}>
                {e.label}
              </option>
            ))}
          </select>
        </label>
        <div className={lbl}>
          <span>Wait</span>
          <div className="flex gap-2">
            <input aria-label="Wait how long" className={`${field} w-20`} inputMode="numeric" value={delayN} onChange={(e) => setDelayN(Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0))} />
            <select aria-label="Wait unit" className={field} value={delayU} onChange={(e) => setDelayU(e.target.value as "days")}>
              <option value="days">days</option>
              <option value="hours">hours</option>
            </select>
          </div>
        </div>
      </div>

      <fieldset className="space-y-2 rounded-lg border p-3">
        <legend className="px-1 text-sm font-semibold">Only if (all must be true)</legend>
        {r.conditions.length === 0 ? <p className="text-xs text-muted-foreground">Always. Delayed rules check these again when they run.</p> : null}
        {r.conditions.map((c, i) => {
          const f = ev.fields.find((x) => x.key === c.field);
          return (
            <div key={i} className="grid gap-2 sm:grid-cols-[1.5fr_1fr_1.5fr_auto]">
              <select aria-label={`Condition ${i + 1} field`} className={field} value={c.field} onChange={(e) => setCond(i, { field: e.target.value, op: ev.fields.find((x) => x.key === e.target.value)?.type === "boolean" ? "is" : "eq", value: "" })}>
                {ev.fields.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
              <select aria-label={`Condition ${i + 1} test`} className={field} value={c.op} onChange={(e) => setCond(i, { op: e.target.value as Condition["op"] })}>
                {(f?.type === "boolean" ? (["is"] as const) : f?.type === "number" ? (["eq", "neq", "gt", "lt"] as const) : OPS.filter((o) => o !== "is" && o !== "gt" && o !== "lt")).map((o) => (
                  <option key={o} value={o}>
                    {OP_LABEL[o]}
                  </option>
                ))}
              </select>
              {f?.type === "boolean" ? (
                <select aria-label={`Condition ${i + 1} value`} className={field} value={c.value} onChange={(e) => setCond(i, { value: e.target.value })}>
                  <option value="true">yes</option>
                  <option value="false">no</option>
                </select>
              ) : f?.options ? (
                <select aria-label={`Condition ${i + 1} value`} className={field} value={c.value} onChange={(e) => setCond(i, { value: e.target.value })}>
                  <option value="">Pick…</option>
                  {f.options.map((o) => (
                    <option key={o} value={o}>
                      {o.toLowerCase().replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              ) : (
                <input aria-label={`Condition ${i + 1} value`} className={field} value={c.value} onChange={(e) => setCond(i, { value: e.target.value })} inputMode={f?.type === "number" ? "decimal" : undefined} />
              )}
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove condition ${i + 1}`} onClick={() => setR({ ...r, conditions: r.conditions.filter((_, j) => j !== i) })}>
                <Trash2 />
              </Button>
            </div>
          );
        })}
        <Button type="button" size="sm" variant="outline" onClick={() => setR({ ...r, conditions: [...r.conditions, { field: ev.fields[0]!.key, op: ev.fields[0]!.type === "boolean" ? "is" : "eq", value: ev.fields[0]!.type === "boolean" ? "true" : "" }] })}>
          <Plus data-icon="inline-start" /> Condition
        </Button>
      </fieldset>

      <fieldset className="space-y-3 rounded-lg border p-3">
        <legend className="px-1 text-sm font-semibold">Then</legend>
        {r.actions.map((a, i) => (
          <div key={i} className="space-y-2 rounded-lg bg-muted/40 p-2">
            <div className="grid gap-2 sm:grid-cols-[1.5fr_2fr_auto]">
              <select aria-label={`Action ${i + 1}`} className={field} value={a.type} onChange={(e) => setAct(i, { type: e.target.value as ActionType, to: e.target.value === "message_customer" || e.target.value === "whatsapp_template" ? "customer" : (a.to ?? "owner") })}>
                {ACTION_TYPES.filter((t) => ev.hasCustomer || (t !== "message_customer" && t !== "whatsapp_template")).map((t) => (
                  <option key={t} value={t}>
                    {ACTION_LABEL[t]}
                  </option>
                ))}
              </select>
              {a.type === "assign" ? (
                <select aria-label={`Action ${i + 1} person`} className={field} value={a.userId ?? ""} onChange={(e) => setAct(i, { userId: e.target.value })}>
                  <option value="">Pick a person…</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              ) : a.type === "message_customer" || a.type === "whatsapp_template" ? (
                <span className="self-center text-sm text-muted-foreground">To the customer, in their latest conversation</span>
              ) : (
                <select aria-label={`Action ${i + 1} to`} className={field} value={a.to ?? "owner"} onChange={(e) => setAct(i, { to: e.target.value })}>
                  {a.type === "email" && ev.hasCustomer ? <option value="customer">The customer</option> : null}
                  {RECIPIENTS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                  {users.map((u) => (
                    <option key={u.id} value={`user:${u.id}`}>
                      {u.name}
                    </option>
                  ))}
                </select>
              )}
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove action ${i + 1}`} disabled={r.actions.length === 1} onClick={() => setR({ ...r, actions: r.actions.filter((_, j) => j !== i) })}>
                <Trash2 />
              </Button>
            </div>
            {a.type === "whatsapp_template" ? (
              <label className={lbl}>
                Approved template name
                <input className={field} value={a.template ?? ""} onChange={(e) => setAct(i, { template: e.target.value })} />
              </label>
            ) : null}
            {a.type !== "message_customer" && a.type !== "whatsapp_template" ? (
              <label className={lbl}>
                {a.type === "email" ? "Subject" : "Title"}
                <input className={field} value={a.title ?? ""} onChange={(e) => setAct(i, { title: e.target.value })} />
              </label>
            ) : null}
            <label className={lbl}>
              {a.type === "message_customer" || a.type === "whatsapp_template" ? "Message" : "Details"}
              <textarea className="min-h-16 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={a.body ?? ""} onChange={(e) => setAct(i, { body: e.target.value })} />
            </label>
            {a.type === "task" || a.type === "event" ? (
              <label className={lbl}>
                {a.type === "task" ? "Due in (days)" : "On the day (days from now)"}
                <input className={`${field} w-24`} inputMode="numeric" value={a.dueInDays ?? 0} onChange={(e) => setAct(i, { dueInDays: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
              </label>
            ) : null}
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setR({ ...r, actions: [...r.actions, { type: "notify", to: "owner", title: "", body: "" }] })}>
          <Plus data-icon="inline-start" /> Action
        </Button>
        <p className="text-xs text-muted-foreground">You can use {placeholders} in titles and messages.</p>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {initial?.id ? "Save rule" : "Create rule"}
        </Button>
        {onDone ? (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function RuleRow({ rule, users, summary }: { rule: RuleInput & { id: string }; users: Array<{ id: string; name: string }>; summary: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [on, setOn] = useState(rule.isActive);
  const act = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const res = await fn();
      if (res.ok) {
        toast.success(res.message);
        router.refresh();
      } else toast.error(res.error);
    });
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="font-medium">{rule.name}</span>
          <span className="block text-xs text-muted-foreground">{summary}</span>
        </span>
        <span className="flex flex-wrap gap-1">
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={on}
              disabled={pending}
              onChange={(e) => {
                const next = e.target.checked;
                setOn(next);
                act(() => toggleRuleAction(rule.id, next));
              }} aria-label={`${rule.name} on`} /> On
          </label>
          <Button size="sm" variant="outline" onClick={() => setEditing((x) => !x)} aria-label={`Edit ${rule.name}`}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} aria-label={`Delete ${rule.name}`} onClick={() => confirm(`Delete "${rule.name}"?`) && act(() => deleteRuleAction(rule.id))}>
            Delete
          </Button>
        </span>
      </div>
      {editing ? <RuleEditor initial={rule} users={users} onDone={() => setEditing(false)} /> : null}
    </li>
  );
}

export function RunNow() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await runNowAction();
          if (r.ok) toast.success(r.message);
          router.refresh();
        })
      }
    >
      Check now
    </Button>
  );
}
