"use client";

import { Check, RefreshCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import {
  approvePeriodAction,
  decideTimeRequestAction,
  importBiometricAction,
  regenerateTimesheetsAction,
  registerKioskAction,
  revokeKioskAction,
  type Result,
} from "../actions";
import type { RequestKind } from "../service";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<Result<unknown>>, after?: () => void) =>
      start(async () => {
        const r = await fn();
        if (r.ok) {
          toast.success(r.message ?? "Done");
          after?.();
          router.refresh();
        } else toast.error(r.error ?? "Something went wrong.");
      }),
  };
}

export function PeriodControls({ start, end, today }: { start: string; end: string; today: string }) {
  const { pending, run } = useRun();
  const [day, setDay] = useState(today);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="space-y-1.5">
        <Label htmlFor="rebuild-day">Rebuild a day from punches</Label>
        <div className="flex gap-2">
          <Input id="rebuild-day" type="date" value={day} onChange={(e) => setDay(e.target.value)} className="w-44" />
          <Button variant="outline" disabled={pending} onClick={() => run(() => regenerateTimesheetsAction(day))}>
            <RefreshCw data-icon="inline-start" /> Rebuild
          </Button>
        </div>
      </div>
      <Button
        disabled={pending}
        onClick={() => {
          if (confirm(`Approve and lock all timesheets from ${start} to ${end}? Changes after this go through corrections.`)) run(() => approvePeriodAction(start, end));
        }}
      >
        <Check data-icon="inline-start" /> Approve timesheets for period
      </Button>
    </div>
  );
}

export function DecideButtons({ kind, id }: { kind: RequestKind; id: string }) {
  const { pending, run } = useRun();
  return (
    <div className="flex gap-1.5">
      <Button size="sm" disabled={pending} onClick={() => run(() => decideTimeRequestAction(kind, id, true))}>
        <Check data-icon="inline-start" /> Approve
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => {
          const note = prompt("Reason for rejecting (shown to the employee)");
          if (note) run(() => decideTimeRequestAction(kind, id, false, note));
        }}
      >
        <X data-icon="inline-start" /> Reject
      </Button>
    </div>
  );
}

export function BiometricImportForm({ mapping }: { mapping: { employeeNo: string; timestamp: string; type: string | null } | null }) {
  const { pending, run } = useRun();
  return (
    <form className="grid gap-3 sm:grid-cols-2" action={(fd) => run(() => importBiometricAction(fd))}>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="bio-file">CSV from the biometric device</Label>
        <Input id="bio-file" name="file" type="file" accept=".csv,.txt" required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="bio-no">Employee no. column</Label>
        <Input id="bio-no" name="colEmployeeNo" defaultValue={mapping?.employeeNo ?? "EmpNo"} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="bio-time">Date and time column</Label>
        <Input id="bio-time" name="colTimestamp" defaultValue={mapping?.timestamp ?? "DateTime"} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="bio-type">In/out column (optional)</Label>
        <Input id="bio-type" name="colType" defaultValue={mapping?.type ?? ""} placeholder="Leave blank to alternate in/out" />
      </div>
      <div className="flex items-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Importing…" : "Import punches"}
        </Button>
      </div>
    </form>
  );
}

export function KioskControls({ devices }: { devices: Array<{ id: string; name: string; lastSeenAt: string | null; revoked: boolean }> }) {
  const { pending, run } = useRun();
  const [name, setName] = useState("Plant gate");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="kiosk-name">Register this device as a kiosk</Label>
          <Input id="kiosk-name" value={name} onChange={(e) => setName(e.target.value)} className="w-56" />
        </div>
        <Button disabled={pending} onClick={() => run(() => registerKioskAction(name), () => window.open("/kiosk", "_blank"))}>
          Register and open kiosk
        </Button>
      </div>
      <ul className="divide-y text-sm">
        {devices.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-2 py-2">
            <span>
              {d.name} <span className="text-muted-foreground">· {d.revoked ? "revoked" : d.lastSeenAt ? `last used ${d.lastSeenAt}` : "not used yet"}</span>
            </span>
            {!d.revoked ? (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => revokeKioskAction(d.id))}>
                Revoke
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
