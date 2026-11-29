"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { openLeaveYearAction } from "../actions";

export function OpenYearButton({ year }: { year: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await openLeaveYearAction(year);
          if (r.ok) {
            toast.success(r.message ?? "Done");
            router.refresh();
          } else toast.error(r.error ?? "Couldn't open the year.");
        })
      }
    >
      Open {year} leave year
    </Button>
  );
}
