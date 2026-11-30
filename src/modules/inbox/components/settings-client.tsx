"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { deleteCannedAction, deleteRuleAction, saveCannedAction, saveInboxSettingAction, saveRuleAction, type ActionResult } from "../actions";

import { fieldCls } from "./inbox-client";

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<ActionResult>, after?: () => void) =>
      start(async () => {
        const r = await fn();
        if (r.ok) {
          toast.success(r.message ?? "Done");
          after?.();
          router.refresh();
        } else toast.error(r.error ?? "Something went wrong.");
      }),
  };
}

export function CannedForm() {
  const { pending, run } = useAct();
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(() => saveCannedAction(fd), () => setKey((k) => k + 1));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
        <label className="block space-y-1.5 text-sm font-medium">
          Title
          <input name="title" className={fieldCls} required placeholder="Inspection schedule" />
        </label>
        <label className="block space-y-1.5 text-sm font-medium">
          Channel
          <select name="channel" className={fieldCls}>
            <option value="">Any</option>
            <option value="WHATSAPP">WhatsApp</option>
            <option value="MESSENGER">Messenger</option>
            <option value="VIBER">Viber</option>
            <option value="EMAIL">Email</option>
            <option value="WEBSITE_FORM">Website</option>
          </select>
        </label>
      </div>
      <label className="block space-y-1.5 text-sm font-medium">
        Text (use {"{{firstName}}"}, {"{{name}}"}, {"{{reference}}"})
        <textarea name="body" className="min-h-20 w-full rounded-lg border border-input bg-transparent p-2 text-sm" required />
      </label>
      <div>
        <Button type="submit" disabled={pending}>
          Add canned reply
        </Button>
      </div>
    </form>
  );
}

export function DeleteButton({ kind, id, label }: { kind: "canned" | "rule"; id: string; label: string }) {
  const { pending, run } = useAct();
  return (
    <Button size="icon" variant="ghost" aria-label={`Remove ${label}`} disabled={pending} onClick={() => run(() => (kind === "canned" ? deleteCannedAction(id) : deleteRuleAction(id)))}>
      <Trash2 />
    </Button>
  );
}

export function RuleForm({ agents }: { agents: Array<{ id: string; name: string | null }> }) {
  const { pending, run } = useAct();
  const [kind, setKind] = useState("LEAD_TYPE");
  const [match, setMatch] = useState("SITE_INSPECTION");
  const [users, setUsers] = useState<string[]>([]);
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5 text-sm font-medium">
          Rule
          <select className={fieldCls} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="LEAD_TYPE">By lead type</option>
            <option value="PROVINCE">By province (PSGC code prefix)</option>
            <option value="ROUND_ROBIN">Round-robin (fallback)</option>
          </select>
        </label>
        {kind === "LEAD_TYPE" ? (
          <label className="block space-y-1.5 text-sm font-medium">
            Lead type
            <select className={fieldCls} value={match} onChange={(e) => setMatch(e.target.value)}>
              <option value="SITE_INSPECTION">Site inspection</option>
              <option value="QUOTATION">Quotation</option>
              <option value="DEALER_APPLICATION">Agent application</option>
              <option value="CONTACT">Contact</option>
            </select>
          </label>
        ) : kind === "PROVINCE" ? (
          <label className="block space-y-1.5 text-sm font-medium">
            PSGC prefix (e.g. 04021 for Cavite)
            <input className={fieldCls} value={match} onChange={(e) => setMatch(e.target.value)} />
          </label>
        ) : null}
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Assign to (in turn)</legend>
        <div className="flex flex-wrap gap-3">
          {agents.map((a) => (
            <label key={a.id} className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" checked={users.includes(a.id)} onChange={(e) => setUsers((u) => (e.target.checked ? [...u, a.id] : u.filter((x) => x !== a.id)))} />
              {a.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <Button disabled={pending} onClick={() => run(() => saveRuleAction({ kind, matchValue: kind === "ROUND_ROBIN" ? "" : match, userIds: users }), () => setUsers([]))}>
          Add rule
        </Button>
      </div>
    </div>
  );
}

export function InboxSetting({ settingKey, label, value, options }: { settingKey: string; label: string; value: string; options: Array<[string, string]> }) {
  const { pending, run } = useAct();
  const id = settingKey.replace(/\W/g, "-");
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select id={id} className={fieldCls} defaultValue={value} disabled={pending} onChange={(e) => run(() => saveInboxSettingAction(settingKey, e.target.value))}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}
