"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

export function SubmitButton({
  children,
  pendingText,
}: {
  children: React.ReactNode;
  pendingText?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      size="lg"
      className="group h-11 w-full text-[15px] font-semibold"
      disabled={pending}
      aria-busy={pending}
    >
      {pending ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
      {pending ? (pendingText ?? "Please wait…") : children}
      {pending ? null : (
        <ArrowRight
          className="transition-transform group-hover:translate-x-0.5"
          data-icon="inline-end"
        />
      )}
    </Button>
  );
}
