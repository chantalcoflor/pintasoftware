import type { Metadata } from "next";

import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h2 className="text-3xl font-bold">Choose a new password</h2>
        <p className="text-muted-foreground">
          At least 12 characters, mixing letters, numbers or symbols.
        </p>
      </div>
      <ResetForm token={token} />
    </div>
  );
}
