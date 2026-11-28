import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getSession } from "@/lib/auth/session";

import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>;
}) {
  const session = await getSession();
  if (session && !session.user.mustChangePassword) redirect(session.user.homePath);
  const { next, reset } = await searchParams;
  return (
    <div className="space-y-8">
      <div className="space-y-2.5">
        <p className="text-sm font-medium text-orange-700 dark:text-orange-400">Welcome back</p>
        <h1 className="text-[2rem] leading-tight font-semibold tracking-tight">Sign in to Pinta</h1>
        <p className="text-[15px] text-muted-foreground">
          Use your work email, username or employee number.
        </p>
      </div>
      {reset ? (
        <p role="status" className="rounded-lg bg-success/10 px-3 py-2.5 text-sm text-success">
          Your password was changed. Sign in with the new one.
        </p>
      ) : null}
      <LoginForm next={next} />
    </div>
  );
}
