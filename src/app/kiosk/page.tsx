import type { Metadata } from "next";

import { PintaLogo } from "@/components/brand/pinta-logo";

import { KioskForm } from "./kiosk-form";

export const metadata: Metadata = { title: "Kiosk" };

/** Plant-gate tablet. Authorized by the kiosk device cookie, not a user session. */
export default function KioskPage() {
  return (
    <main className="bg-ink-900 flex min-h-dvh flex-col items-center justify-center gap-8 p-6 text-white">
      <PintaLogo variant="onDark" className="h-14" />
      <KioskForm />
      <p className="text-xs text-white/50">Enter your employee number and kiosk PIN. Set your PIN under My attendance in Pinta.</p>
    </main>
  );
}
