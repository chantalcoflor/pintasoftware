import { CircleAlert, CircleCheck } from "lucide-react";

import type { FormState } from "@/lib/auth/actions";

export function FormMessage({ state }: { state: FormState }) {
  const errors = [...(state.error ? [state.error] : []), ...(state.errors ?? [])];
  if (errors.length) {
    return (
      <div
        role="alert"
        className="flex gap-2 rounded-lg bg-danger/10 px-3 py-2.5 text-sm text-danger"
      >
        <CircleAlert className="mt-0.5 size-4 shrink-0" />
        <ul className="space-y-0.5">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      </div>
    );
  }
  if (state.message) {
    return (
      <div
        role="status"
        className="flex gap-2 rounded-lg bg-success/10 px-3 py-2.5 text-sm text-success"
      >
        <CircleCheck className="mt-0.5 size-4 shrink-0" />
        <span>{state.message}</span>
      </div>
    );
  }
  return null;
}
