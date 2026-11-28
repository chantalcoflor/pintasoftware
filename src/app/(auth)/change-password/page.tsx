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
        <h2 className="text-3xl font-bold">
          {forced ? "Set your own password" : "Change password"}
        </h2>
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
