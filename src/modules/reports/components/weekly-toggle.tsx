"use client";

import { Mail, MailX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { toggleWeeklyAction } from "../actions";

export function WeeklyToggle({ reportKey, on, departmentId }: { reportKey: string; on: boolean; departmentId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await toggleWeeklyAction(reportKey, !on, departmentId);
          if (r.ok) {
            toast.success(r.message);
            router.refresh();
          } else toast.error(r.error);
        })
      }
    >
      {on ? <MailX data-icon="inline-start" /> : <Mail data-icon="inline-start" />} {on ? "Stop weekly e-mail" : "E-mail me weekly"}
    </Button>
  );
}
