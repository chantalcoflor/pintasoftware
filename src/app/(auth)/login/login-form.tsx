"use client";

import { LockKeyhole } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { PasswordInput } from "@/components/auth/password-input";
import { SubmitButton } from "@/components/auth/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginAction, type FormState } from "@/lib/auth/actions";

export function LoginForm({ next }: { next?: string }) {
  const [state, action] = useActionState<FormState, FormData>(loginAction, {});
  return (
    <form action={action} className="space-y-5" noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <FormMessage state={state} />
      <div className="space-y-2">
        <Label htmlFor="identifier">Email, username or employee no.</Label>
        <Input
          id="identifier"
          name="identifier"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          autoFocus
          className="h-11"
          aria-invalid={Boolean(state.error) || undefined}
        />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Password</Label>
          <Link
            href="/forgot-password"
            className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
          >
            Forgot password?
          </Link>
        </div>
        <PasswordInput id="password" name="password" autoComplete="current-password" required />
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-muted-foreground">
        <Checkbox name="remember" value="on" />
        Keep me signed in on this device for 14 days
      </label>
      <SubmitButton pendingText="Signing in…">Sign in</SubmitButton>
      <p className="flex items-start gap-2 border-t pt-5 text-xs leading-relaxed text-muted-foreground">
        <LockKeyhole className="mt-0.5 size-3.5 shrink-0" />
        For CPPMI staff only. Accounts lock after 5 wrong attempts; ask IT if you&apos;re locked
        out.
      </p>
    </form>
  );
}
