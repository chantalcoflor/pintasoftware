"use client";

import Link from "next/link";
import { useActionState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { SubmitButton } from "@/components/auth/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { forgotPasswordAction, type FormState } from "@/lib/auth/actions";

export default function ForgotPasswordPage() {
  const [state, action] = useActionState<FormState, FormData>(forgotPasswordAction, {});
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-[2rem] leading-tight font-semibold tracking-tight">Forgot password</h1>
        <p className="text-muted-foreground">
          We&apos;ll email you a link to choose a new password.
        </p>
      </div>
      <form action={action} className="space-y-5">
        <FormMessage state={state} />
        <div className="space-y-2">
          <Label htmlFor="identifier">Email, username or employee no.</Label>
          <Input
            id="identifier"
            name="identifier"
            autoComplete="username"
            required
            className="h-11"
          />
        </div>
        <SubmitButton pendingText="Sending…">Send reset link</SubmitButton>
      </form>
      <Link
        href="/login"
        className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
      >
        Back to sign in
      </Link>
    </div>
  );
}
