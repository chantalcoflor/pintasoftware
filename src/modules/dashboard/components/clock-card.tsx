"use client";

import { Loader2, LogIn, LogOut, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { toast } from "sonner";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { punchAction } from "@/modules/timekeeping/actions";
import { queuedPunches, queuePunch, removeQueued } from "@/modules/timekeeping/offline-queue";

/** One-second ticker for the live clock. */
function subscribeClock(onTick: () => void) {
  const t = setInterval(onTick, 1000);
  return () => clearInterval(t);
}

function getPosition(): Promise<GeolocationPosition | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), {
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 30_000,
    }),
  );
}

export function ClockCard({
  clockedIn,
  lastPunch,
  schedule,
}: {
  clockedIn: boolean;
  lastPunch: { type: string; at: string; site: string | null } | null;
  schedule: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const nowMs = useSyncExternalStore(
    subscribeClock,
    () => Math.floor(Date.now() / 1000) * 1000,
    () => 0,
  );
  const now = nowMs ? new Date(nowMs) : null;
  const [queued, setQueued] = useState(0);

  // Sync punches saved while offline, keeping their device time.
  useEffect(() => {
    const flush = async () => {
      if (!navigator.onLine) return;
      const list = await queuedPunches().catch(() => []);
      for (const q of list) {
        const r = await punchAction({ type: q.type, deviceTime: q.deviceTime, lat: q.lat, lng: q.lng, accuracyM: q.accuracyM }).catch(() => null);
        if (r) await removeQueued(q.id!);
        if (r && !r.ok) toast.error("error" in r ? r.error : "A queued punch was rejected.");
      }
      const left = (await queuedPunches().catch(() => [])).length;
      setQueued(left);
      if (list.length && !left) {
        toast.success(`${list.length} offline punch(es) synced`);
        router.refresh();
      }
    };
    void flush();
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, [router]);

  const punch = () =>
    start(async () => {
      const pos = await getPosition();
      const coords = pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: Math.round(pos.coords.accuracy) } : {};
      if (!navigator.onLine) {
        await queuePunch({ type: clockedIn ? "OUT" : "IN", deviceTime: new Date().toISOString(), ...coords });
        setQueued((n) => n + 1);
        toast.info("You're offline. The punch is saved on this phone and will sync when you're back online.");
        return;
      }
      const r = await punchAction({
        type: clockedIn ? "OUT" : "IN",
        ...(pos
          ? {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracyM: Math.round(pos.coords.accuracy),
            }
          : {}),
      });
      if (!r.ok) {
        toast.error("error" in r ? r.error : "Couldn't record your punch.");
        return;
      }
      toast.success(
        `${r.type === "IN" ? "Clocked in" : "Clocked out"} at ${new Date(r.at!).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" })}${pos ? "" : " (no location)"}`,
      );
      router.refresh();
    });

  const time = now?.toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Asia/Manila",
  });
  return (
    <Card className="overflow-hidden border-0 bg-ink-900 text-white">
      <CardContent className="flex flex-col items-center gap-5 py-6 sm:flex-row sm:justify-between">
        <div className="text-center sm:text-left">
          <p className="text-sm text-white/60">{schedule ?? "Mon–Sat 7:00 AM – 4:00 PM"}</p>
          <p
            className="mt-1 font-mono text-4xl font-semibold tabular-nums"
            suppressHydrationWarning
          >
            {time ?? "—"}
          </p>
          <p className="mt-1 flex items-center justify-center gap-1 text-xs text-white/60 sm:justify-start">
            <MapPin className="size-3.5" />
            {queued ? `${queued} punch(es) waiting to sync · ` : ""}
            {lastPunch
              ? `${lastPunch.type === "IN" ? "In" : "Out"} at ${new Date(lastPunch.at).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" })}${lastPunch.site ? ` · ${lastPunch.site}` : ""}`
              : "Not clocked in yet today"}
          </p>
        </div>
        <button
          type="button"
          onClick={punch}
          disabled={pending}
          className={cn(
            "flex size-32 shrink-0 flex-col items-center justify-center gap-1 rounded-full text-base font-semibold shadow-lg transition outline-none focus-visible:ring-4 focus-visible:ring-ring/50 active:scale-95 disabled:opacity-70",
            clockedIn ? "bg-white text-ink-900" : "bg-primary text-primary-foreground",
          )}
        >
          {pending ? (
            <Loader2 className="size-7 animate-spin" />
          ) : clockedIn ? (
            <LogOut className="size-7" />
          ) : (
            <LogIn className="size-7" />
          )}
          {clockedIn ? "Clock out" : "Clock in"}
        </button>
      </CardContent>
    </Card>
  );
}
