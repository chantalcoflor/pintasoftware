"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { PasswordInput } from "@/components/auth/password-input";
import { SubmitButton } from "@/components/auth/submit-button";
import { Label } from "@/components/ui/label";
import { changePasswordAction, type FormState } from "@/lib/auth/actions";

export function ChangePasswordForm() {
  const [state, action] = useActionState<FormState, FormData>(changePasswordAction, {});
  return (
    <form action={action} className="space-y-5">
      <FormMessage state={state} />
      <div className="space-y-2">
        <Label htmlFor="current">Current password</Label>
        <PasswordInput id="current" name="current" autoComplete="current-password" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">New password</Label>
        <PasswordInput id="password" name="password" autoComplete="new-password" required />
        <p className="text-xs text-muted-foreground">
          At least 12 characters and three of: lowercase, uppercase, numbers, symbols.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm">Repeat new password</Label>
        <PasswordInput id="confirm" name="confirm" autoComplete="new-password" required />
      </div>
      <SubmitButton pendingText="Saving…">Save password</SubmitButton>
    </form>
  );
}
