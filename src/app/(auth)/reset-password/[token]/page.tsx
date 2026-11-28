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
        <h1 className="text-[2rem] leading-tight font-semibold tracking-tight">
          Choose a new password
        </h1>
        <p className="text-muted-foreground">
          At least 12 characters, mixing letters, numbers or symbols.
        </p>
      </div>
      <ResetForm token={token} />
    </div>
  );
}
