"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { cancelLeaveAction } from "../actions";

export function CancelLeaveButton({ leaveId, label = "Cancel" }: { leaveId: string; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() => {
        if (!confirm("Cancel this leave request?")) return;
        start(async () => {
          const r = await cancelLeaveAction(leaveId);
          if (r.ok) {
            toast.success(r.message ?? "Cancelled");
            router.refresh();
          } else toast.error(r.error ?? "Couldn't cancel.");
        });
      }}
    >
      {label}
    </Button>
  );
}
