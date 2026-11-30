"use client";

import { RefreshCw, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { retryOutboxAction, retryWebsiteOutboxAction, runSyncAction, type OpsResult } from "../ops-actions";

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<OpsResult>) =>
      start(async () => {
        const r = await fn();
        if (r.ok) {
          toast.success(r.message ?? "Done");
          router.refresh();
        } else toast.error(r.error ?? "Something went wrong.");
      }),
  };
}

export function RetryOutbox({ id }: { id: string }) {
  const { pending, run } = useAct();
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => retryOutboxAction(id))}>
      <RotateCcw data-icon="inline-start" /> Retry
    </Button>
  );
}

export function RetryWebsiteOutbox({ type }: { type: "email" | "crm" }) {
  const { pending, run } = useAct();
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => retryWebsiteOutboxAction(type))}>
      <RotateCcw data-icon="inline-start" /> Retry website {type} outbox
    </Button>
  );
}

export function RunSync({ what }: { what: "website" | "catalog" | "events" }) {
  const { pending, run } = useAct();
  const label = what === "website" ? "Sync leads and orders now" : what === "catalog" ? "Sync catalog now" : "Process pending webhooks";
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => runSyncAction(what))}>
      <RefreshCw data-icon="inline-start" /> {label}
    </Button>
  );
}
