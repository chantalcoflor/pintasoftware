"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { fileTimeRequestAction, setKioskPinAction } from "../actions";

const KINDS = [
  ["OT", "Overtime"],
  ["OB", "Official business"],
  ["SCHEDULE", "Schedule change"],
  ["PUNCH", "Missed punch"],
] as const;

export function TimeRequestForms({ today }: { today: string }) {
  const router = useRouter();
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("OT");
  const [pending, start] = useTransition();
  const [f, setF] = useState<Record<string, string>>({ date: today, startTime: "16:00", endTime: "18:00", type: "OUT", time: "16:00" });
  const [restDay, setRestDay] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = () =>
    start(async () => {
      const payload =
        kind === "OT"
          ? { kind, date: f.date!, startTime: f.startTime!, endTime: f.endTime!, reason: f.reason ?? "" }
          : kind === "OB"
            ? { kind, date: f.date!, location: f.location ?? "", purpose: f.purpose ?? "" }
            : kind === "SCHEDULE"
              ? { kind, date: f.date!, startTime: f.startTime!, endTime: f.endTime!, makeRestDay: restDay, reason: f.reason ?? "" }
              : { kind, date: f.date!, type: f.type as "IN" | "OUT", time: f.time!, reason: f.reason ?? "" };
      const r = await fileTimeRequestAction(payload);
      if (r.ok) {
        toast.success(r.message ?? "Sent");
        setF((x) => ({ ...x, reason: "", location: "", purpose: "" }));
        router.refresh();
      } else toast.error(r.error ?? "Couldn't send the request.");
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Request type">
        {KINDS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            onClick={() => setKind(k)}
            className={cn("min-h-9 rounded-full border px-3 text-sm", kind === k ? "bg-secondary text-secondary-foreground border-secondary" : "hover:bg-muted")}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="tr-date">Date</Label>
          <Input id="tr-date" type="date" value={f.date} onChange={set("date")} />
        </div>
        {kind === "OT" || kind === "SCHEDULE" ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="tr-start">{kind === "OT" ? "From" : "New start"}</Label>
              <Input id="tr-start" type="time" value={f.startTime} onChange={set("startTime")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tr-end">{kind === "OT" ? "To" : "New end"}</Label>
              <Input id="tr-end" type="time" value={f.endTime} onChange={set("endTime")} />
            </div>
          </>
        ) : null}
        {kind === "PUNCH" ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="tr-type">Missed</Label>
              <select id="tr-type" className="bg-background h-10 w-full rounded-lg border px-3 text-sm" value={f.type} onChange={set("type")}>
                <option value="IN">Time in</option>
                <option value="OUT">Time out</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tr-time">Actual time</Label>
              <Input id="tr-time" type="time" value={f.time} onChange={set("time")} />
            </div>
          </>
        ) : null}
        {kind === "OB" ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="tr-loc">Where</Label>
              <Input id="tr-loc" value={f.location ?? ""} onChange={set("location")} placeholder="e.g. SM Bacoor site" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tr-purpose">Purpose</Label>
              <Input id="tr-purpose" value={f.purpose ?? ""} onChange={set("purpose")} placeholder="e.g. Roof inspection" />
            </div>
          </>
        ) : (
          <div className="space-y-1.5 sm:col-span-3">
            <Label htmlFor="tr-reason">Reason</Label>
            <Textarea id="tr-reason" value={f.reason ?? ""} onChange={set("reason")} />
          </div>
        )}
        {kind === "SCHEDULE" ? (
          <label className="flex min-h-10 items-center gap-2 text-sm sm:col-span-3">
            <Checkbox checked={restDay} onCheckedChange={(v) => setRestDay(Boolean(v))} /> Make this day a rest day instead
          </label>
        ) : null}
      </div>
      <Button onClick={submit} disabled={pending}>
        {pending ? "Sending…" : "Send for approval"}
      </Button>
    </div>
  );
}

export function KioskPinForm() {
  const [pin, setPin] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await setKioskPinAction(pin);
          if (r.ok) {
            toast.success(r.message ?? "Saved");
            setPin("");
          } else toast.error(r.error ?? "Couldn't save the PIN.");
        });
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="kiosk-pin">New 4-digit PIN</Label>
        <Input id="kiosk-pin" inputMode="numeric" pattern="\d{4}" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} className="w-32 font-mono tracking-[0.4em]" />
      </div>
      <Button type="submit" variant="outline" disabled={pending || pin.length !== 4}>
        Save PIN
      </Button>
    </form>
  );
}
