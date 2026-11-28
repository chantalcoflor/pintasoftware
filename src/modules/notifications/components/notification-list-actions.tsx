"use client";

import { CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useTransition } from "react";

import { Button } from "@/components/ui/button";

import { markAllNotificationsRead, openNotification, saveEmailPreferences } from "../actions";

export function MarkAllReadButton({ disabled }: { disabled: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled || pending}
      onClick={() => start(() => markAllNotificationsRead())}
    >
      <CheckCheck data-icon="inline-start" /> Mark all as read
    </Button>
  );
}

export function OpenNotificationButton({
  id,
  children,
  className,
}: {
  id: string;
  children: React.ReactNode;
  className?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={className}
      onClick={() =>
        start(async () => {
          const href = await openNotification(id);
          if (href) router.push(href);
          else router.refresh();
        })
      }
    >
      {children}
    </button>
  );
}

export function EmailPreferencesForm({
  kinds,
  prefs,
}: {
  kinds: ReadonlyArray<{ kind: string; label: string }>;
  prefs: Record<string, boolean>;
}) {
  const [state, action, pending] = useActionState(saveEmailPreferences, {});
  return (
    <form action={action} className="space-y-3">
      {kinds.map((k) => (
        <label key={k.kind} className="flex min-h-9 items-center gap-3 text-sm">
          <input
            type="checkbox"
            name={k.kind}
            defaultChecked={prefs[k.kind] !== false}
            className="size-4 accent-primary"
          />
          {k.label}
        </label>
      ))}
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          Save preferences
        </Button>
        {state.ok ? (
          <span role="status" className="text-sm text-success">
            Saved
          </span>
        ) : null}
      </div>
    </form>
  );
}
