import type { Metadata } from "next";

import { requireUser } from "@/lib/auth/permissions";

import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Change password" };

export default async function ChangePasswordPage() {
  const session = await requireUser({ path: "/change-password" });
  const forced = session.user.mustChangePassword;
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-[2rem] leading-tight font-semibold tracking-tight">
          {forced ? "Set your own password" : "Change password"}
        </h1>
        <p className="text-muted-foreground">
          {forced
            ? `Hi ${session.user.name ?? ""}. Before you continue, replace the temporary password with one only you know.`
            : "Other devices will be signed out."}
        </p>
      </div>
      <ChangePasswordForm />
    </div>
  );
}
