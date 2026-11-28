import type { Metadata } from "next";

import { requireUser } from "@/lib/auth/permissions";

import { TwoFactorSetup, TwoFactorVerify } from "./two-factor-forms";

export const metadata: Metadata = { title: "Two-factor verification" };

export default async function TwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; setup?: string }>;
}) {
  const session = await requireUser({ path: "/two-factor" });
  const { next, setup } = await searchParams;
  const enrolling = !session.user.twoFactorEnabled || setup === "1";
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h2 className="text-3xl font-bold">
          {enrolling ? "Turn on two-factor sign-in" : "Enter your code"}
        </h2>
        <p className="text-muted-foreground">
          {enrolling
            ? "Scan the QR code with Google Authenticator, Microsoft Authenticator or 1Password, then enter the 6-digit code."
            : "Open your authenticator app and enter the 6-digit code for Pinta."}
        </p>
      </div>
      {enrolling ? <TwoFactorSetup /> : <TwoFactorVerify next={next} />}
    </div>
  );
}
