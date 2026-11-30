"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { leadValueAction } from "../actions";

/** Estimated deal value (₱), saved on blur. */
export function LeadValueInput({ leadId, value, name }: { leadId: string; value: number | null; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState(value ? String(value / 100) : "");
  return (
    <input
      aria-label={`Estimated value for ${name} (₱)`}
      inputMode="decimal"
      placeholder="Value ₱"
      disabled={pending}
      className="h-9 w-full rounded-lg border border-input bg-transparent px-2 text-right text-sm tabular-nums"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        const n = Number(v.replace(/,/g, "") || 0);
        if (!Number.isFinite(n) || Math.round(n * 100) === (value ?? 0)) return;
        start(async () => {
          const r = await leadValueAction(leadId, n);
          if (r.ok) router.refresh();
          else toast.error(r.error ?? "Couldn't save.");
        });
      }}
    />
  );
}
