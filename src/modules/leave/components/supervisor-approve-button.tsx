"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { supervisorApproveAction } from "../actions";

export function SupervisorApproveButton({ leaveId }: { leaveId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await supervisorApproveAction(leaveId);
          if (r.ok) {
            toast.success(r.message ?? "Approved");
            router.refresh();
          } else toast.error(r.error ?? "Couldn't approve.");
        })
      }
    >
      Approve
    </Button>
  );
}
