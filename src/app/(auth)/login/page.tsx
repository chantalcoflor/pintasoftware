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
      <div className="space-y-2">
        <h2 className="text-3xl font-bold">Sign in</h2>
        <p className="text-muted-foreground">Welcome back. Use your Pinta account.</p>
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
