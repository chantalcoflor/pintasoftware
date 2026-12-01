import { WifiOff } from "lucide-react";
import type { Metadata } from "next";

import { RetryButton } from "./retry-button";

export const metadata: Metadata = { title: "Offline" };
export const dynamic = "force-static";

/** Shown by the service worker when a page isn't cached and there is no signal. Bilingual on purpose. */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <WifiOff className="size-10 text-muted-foreground" aria-hidden />
      <h1 className="text-2xl font-semibold tracking-tight">You&apos;re offline · Offline ka</h1>
      <p className="text-sm text-muted-foreground">
        Pinta needs a connection for this page. Clock-ins and field-report drafts are saved on your phone and sent when you&apos;re back online.
      </p>
      <p className="text-sm text-muted-foreground">
        Kailangan ng internet para sa page na ito. Ang clock-in at draft ng field report ay naka-save sa phone mo at ipapadala pagbalik ng signal.
      </p>
      <RetryButton />
    </main>
  );
}
