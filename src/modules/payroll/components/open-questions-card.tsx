"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Checkbox } from "@/components/ui/checkbox";

import { resolveOpenQuestionAction } from "../actions";

/** ADMIN dashboard checklist of the payroll decisions still open (Stage 7B). */
export function OpenQuestionsList({ items }: { items: Array<{ id: string; text: string }> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ul className="space-y-1">
      {items.map((q) => (
        <li key={q.id}>
          <label className="flex min-h-11 items-start gap-3 py-1 text-sm">
            <Checkbox
              className="mt-0.5"
              disabled={pending}
              onCheckedChange={(v) =>
                start(async () => {
                  const r = await resolveOpenQuestionAction(q.id, Boolean(v));
                  if (r.ok) {
                    toast.success(r.message ?? "Saved");
                    router.refresh();
                  } else toast.error(r.error ?? "Couldn't save.");
                })
              }
            />
            <span>{q.text}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}
