"use client";

import { WifiOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useSyncExternalStore } from "react";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** Registers the service worker and shows a banner while the phone is offline. */
export function PwaClient({ dev }: { dev: boolean }) {
  const t = useTranslations("offline");
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(dev ? "/sw.js?dev=1" : "/sw.js", { scope: "/" }).catch(() => undefined);
  }, [dev]);
  if (online) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 bg-ink-900 px-4 py-2 text-center text-sm text-white">
      <WifiOff className="size-4 shrink-0" aria-hidden /> {t("banner")}
    </div>
  );
}

/** Tell the service worker to forget cached pages (call before signing out). */
export function clearPwaCache() {
  try {
    navigator.serviceWorker?.controller?.postMessage("pinta:clear");
  } catch {
    // no service worker
  }
}
