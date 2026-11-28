"use client";

import Image from "next/image";
import { useActionState, useEffect, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { SubmitButton } from "@/components/auth/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  confirmTwoFactorSetup,
  startTwoFactorSetup,
  verifyTwoFactorAction,
  type FormState,
} from "@/lib/auth/actions";

function CodeField() {
  return (
    <div className="space-y-2">
      <Label htmlFor="code">6-digit code</Label>
      <Input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        required
        autoFocus
        className="h-12 text-center font-mono text-xl tracking-[0.5em]"
      />
    </div>
  );
}

export function TwoFactorVerify({ next }: { next?: string }) {
  const [state, action] = useActionState<FormState, FormData>(verifyTwoFactorAction, {});
  return (
    <form action={action} className="space-y-5">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <FormMessage state={state} />
      <CodeField />
      <SubmitButton pendingText="Checking…">Verify</SubmitButton>
    </form>
  );
}

export function TwoFactorSetup() {
  const [state, action] = useActionState<FormState, FormData>(confirmTwoFactorSetup, {});
  const [qr, setQr] = useState<{ qr: string; secret: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void startTwoFactorSetup().then((r) => alive && setQr(r));
    return () => {
      alive = false;
    };
  }, []);
  return (
    <form action={action} className="space-y-5">
      <FormMessage state={state} />
      <div className="grid place-items-center rounded-xl border bg-card p-4">
        {qr ? (
          <>
            <Image
              src={qr.qr}
              alt="QR code for your authenticator app"
              width={220}
              height={220}
              unoptimized
            />
            <p className="mt-2 text-center text-xs break-all text-muted-foreground">
              Can&apos;t scan? Enter this key:{" "}
              <span className="font-mono text-foreground">{qr.secret}</span>
            </p>
          </>
        ) : (
          <div className="size-[220px] animate-pulse rounded-lg bg-muted" />
        )}
      </div>
      <CodeField />
      <SubmitButton pendingText="Checking…">Turn on</SubmitButton>
    </form>
  );
}
