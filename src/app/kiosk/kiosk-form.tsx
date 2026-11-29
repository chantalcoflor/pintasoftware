"use client";

import { Camera, CheckCircle2, XCircle } from "lucide-react";
import { useRef, useState, useSyncExternalStore, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { kioskPunchAction } from "@/modules/timekeeping/actions";

function subscribe(cb: () => void) {
  const t = setInterval(cb, 1000);
  return () => clearInterval(t);
}

export function KioskForm() {
  const nowMs = useSyncExternalStore(subscribe, () => Math.floor(Date.now() / 1000) * 1000, () => 0);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const time = nowMs ? new Date(nowMs).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "Asia/Manila" }) : "";
  return (
    <div className="w-full max-w-sm space-y-6 text-center">
      <p className="font-mono text-5xl font-semibold tabular-nums" suppressHydrationWarning>
        {time}
      </p>
      <form
        ref={formRef}
        className="space-y-3"
        action={(fd) =>
          start(async () => {
            const r = await kioskPunchAction(fd);
            setResult({ ok: r.ok, text: r.ok ? (r.message ?? "Recorded") : (r.error ?? "Try again.") });
            formRef.current?.reset();
            setTimeout(() => setResult(null), 5000);
          })
        }
      >
        <Input name="employeeNo" inputMode="numeric" autoComplete="off" placeholder="Employee no." required className="h-14 bg-white text-center text-2xl text-ink-900" aria-label="Employee number" />
        <Input name="pin" type="password" inputMode="numeric" maxLength={4} autoComplete="off" placeholder="PIN" required className="h-14 bg-white text-center text-2xl tracking-[0.5em] text-ink-900" aria-label="PIN" />
        <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/20 text-sm text-white/80">
          <Camera className="size-4" /> Take a photo (optional)
          <input name="photo" type="file" accept="image/*" capture="user" className="sr-only" />
        </label>
        <Button type="submit" size="lg" className="h-14 w-full text-lg" disabled={pending}>
          {pending ? "Recording…" : "Clock in / out"}
        </Button>
      </form>
      {result ? (
        <p role="status" className={`flex items-center justify-center gap-2 rounded-lg p-3 text-lg font-medium ${result.ok ? "bg-emerald-500/20 text-emerald-200" : "bg-red-500/20 text-red-200"}`}>
          {result.ok ? <CheckCircle2 /> : <XCircle />} {result.text}
        </p>
      ) : null}
    </div>
  );
}
