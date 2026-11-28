"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import {
  decideProfileChangeAction,
  requestCoeAction,
  requestProfileChangeAction,
  type Result,
} from "../actions";
import { saveTemplateAction } from "../template-actions";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<Result<unknown>>, after?: () => void) =>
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

export function DecideRequestButtons({ requestId }: { requestId: string }) {
  const { pending, run } = useRun();
  return (
    <div className="flex gap-2">
      <Button
        size="sm"
        disabled={pending}
        onClick={() => run(() => decideProfileChangeAction(requestId, true))}
      >
        Approve
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => {
          const note = window.prompt("Reason for rejecting (shown to the employee)") ?? undefined;
          if (note !== undefined) run(() => decideProfileChangeAction(requestId, false, note));
        }}
      >
        Reject
      </Button>
    </div>
  );
}

const FIELDS = [
  ["address", "Address"],
  ["mobile", "Mobile"],
  ["personalEmail", "Personal email"],
  ["emergencyContactName", "Emergency contact name"],
  ["emergencyContactRelation", "Emergency contact relationship"],
  ["emergencyContactPhone", "Emergency contact phone"],
  ["bankName", "Bank"],
  ["bankAccount", "Bank account number"],
] as const;

export function ProfileChangeForm({
  current,
}: {
  current: Partial<Record<(typeof FIELDS)[number][0], string | null>>;
}) {
  const { pending, run } = useRun();
  const [v, setV] = useState<Record<string, string>>({});
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => requestProfileChangeAction(v),
          () => setV({}),
        );
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map(([k, label]) => (
          <div key={k} className="space-y-1.5">
            <Label htmlFor={`chg-${k}`}>{label}</Label>
            <Input
              id={`chg-${k}`}
              value={v[k] ?? ""}
              onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))}
              placeholder={
                k === "bankAccount" ? "Enter a new number to change it" : (current[k] ?? "—")
              }
              autoComplete="off"
            />
          </div>
        ))}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="chg-reason">Note to HR (optional)</Label>
          <Textarea
            id="chg-reason"
            value={v.reason ?? ""}
            onChange={(e) => setV((x) => ({ ...x, reason: e.target.value }))}
          />
        </div>
      </div>
      <Button
        type="submit"
        disabled={pending || !Object.entries(v).some(([k, x]) => k !== "reason" && x.trim())}
      >
        Send to HR for approval
      </Button>
    </form>
  );
}

export function CoeRequestForm() {
  const { pending, run } = useRun();
  const [purpose, setPurpose] = useState("");
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => requestCoeAction(purpose),
          () => setPurpose(""),
        );
      }}
    >
      <div className="min-w-56 flex-1 space-y-1.5">
        <Label htmlFor="coe-purpose">Purpose</Label>
        <Input
          id="coe-purpose"
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
          placeholder="e.g. bank loan, visa application"
        />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        Request COE
      </Button>
    </form>
  );
}

export function TemplateEditor({
  templateKey,
  name,
  body,
  fields,
}: {
  templateKey: string;
  name: string;
  body: string;
  fields: string[];
}) {
  const { pending, run } = useRun();
  const [text, setText] = useState(body);
  return (
    <div className="space-y-3">
      <Label htmlFor={`tpl-${templateKey}`}>{name}</Label>
      <Textarea
        id={`tpl-${templateKey}`}
        rows={10}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="font-mono text-xs"
      />
      <p className="text-xs text-muted-foreground">
        Merge fields: {fields.map((f) => `{{${f}}}`).join(" ")}
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={pending || text === body}
          onClick={() => run(() => saveTemplateAction(templateKey, text))}
        >
          Save template
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            run(
              () => saveTemplateAction(templateKey, null),
              () => window.location.reload(),
            )
          }
        >
          Reset to default
        </Button>
      </div>
    </div>
  );
}
