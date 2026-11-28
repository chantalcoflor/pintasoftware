"use client";

import { BellRing } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { sendReceiptReminder } from "../actions";

export function ReminderButton({ id, pending: count }: { id: string; pending: number }) {
  const [pending, start] = useTransition();
  return (
    <Button
      disabled={pending || count === 0}
      onClick={() =>
        start(async () => {
          const r = await sendReceiptReminder(id);
          if (r.error) toast.error(r.error);
          else toast.success(`Reminder sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}`);
        })
      }
    >
      <BellRing data-icon="inline-start" /> Send reminder{count ? ` (${count})` : ""}
    </Button>
  );
}
