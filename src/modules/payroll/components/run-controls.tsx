"use client";

import { Calculator, Check, Lock, RefreshCw, Undo2, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import {
  approveRunAction,
  computeRunAction,
  createRunAction,
  computeThirteenthAction,
  deleteAdjustmentAction,
  lockRunAction,
  markPaidAction,
  rebuildAttendanceAction,
  reopenRunAction,
  saveSettingAction,
  type ActionResult,
} from "../actions";

const selectCls =
  "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9";

export function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<ActionResult>, after?: (r: ActionResult) => void) =>
      start(async () => {
        const r = await fn();
        if (r.ok) {
          toast.success(r.message ?? "Done");
          after?.(r);
          router.refresh();
        } else toast.error(r.error ?? "Something went wrong.");
      }),
  };
}

export function NewRunForm({ codes, defaultCode, defaultMode }: { codes: Array<{ code: string; label: string }>; defaultCode: string; defaultMode: string }) {
  const router = useRouter();
  const { pending, run } = useAction();
  const [code, setCode] = useState(defaultCode);
  const [mode, setMode] = useState(defaultMode);
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end">
      <div className="space-y-1.5">
        <Label htmlFor="run-code">Cut-off</Label>
        <select id="run-code" className={selectCls} value={code} onChange={(e) => setCode(e.target.value)}>
          {codes.map((c) => (
            <option key={c.code} value={c.code}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="run-mode">Method</Label>
        <select id="run-mode" className={selectCls} value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="COMPLIANT">Compliant (DOLE / BIR)</option>
          <option value="LEGACY">CPPMI workbook (legacy)</option>
        </select>
      </div>
      <Button disabled={pending} onClick={() => run(() => createRunAction(code, mode), (r) => r.id && router.push(`/admin/payroll/runs/${r.id}`))}>
        <Calculator data-icon="inline-start" /> Start run
      </Button>
    </div>
  );
}

export function RunControls({ runId, status, canApprove, payDate }: { runId: string; status: string; canApprove: boolean; payDate: string }) {
  const { pending, run } = useAction();
  const [day, setDay] = useState(payDate);
  const editable = status === "DRAFT" || status === "COMPUTED";
  return (
    <div className="flex flex-wrap items-end gap-2">
      {editable ? (
        <>
          <Button variant="outline" disabled={pending} onClick={() => run(() => rebuildAttendanceAction(runId))}>
            <RefreshCw data-icon="inline-start" /> Rebuild from timesheets
          </Button>
          <Button disabled={pending} onClick={() => run(() => computeRunAction(runId))}>
            <Calculator data-icon="inline-start" /> {status === "COMPUTED" ? "Compute again" : "Compute"}
          </Button>
        </>
      ) : null}
      {canApprove && status === "COMPUTED" ? (
        <Button variant="outline" disabled={pending} onClick={() => confirm("Approve this payroll run? Figures can't change after approval unless you send it back.") && run(() => approveRunAction(runId))}>
          <Check data-icon="inline-start" /> Approve
        </Button>
      ) : null}
      {canApprove && status === "APPROVED" ? (
        <>
          <Button variant="outline" disabled={pending} onClick={() => run(() => reopenRunAction(runId))}>
            <Undo2 data-icon="inline-start" /> Send back
          </Button>
          <div className="space-y-1.5">
            <Label htmlFor="pay-day">Paid on</Label>
            <Input id="pay-day" type="date" value={day} onChange={(e) => setDay(e.target.value)} className="w-44" />
          </div>
          <Button disabled={pending} onClick={() => confirm("Mark paid? Loan deductions post to the ledgers and employees can see their payslips.") && run(() => markPaidAction(runId, day))}>
            <Wallet data-icon="inline-start" /> Mark paid
          </Button>
        </>
      ) : null}
      {canApprove && status === "PAID" ? (
        <Button variant="outline" disabled={pending} onClick={() => confirm("Lock this run and its timesheets? This can't be undone.") && run(() => lockRunAction(runId))}>
          <Lock data-icon="inline-start" /> Lock
        </Button>
      ) : null}
    </div>
  );
}

export function RemoveAdjustment({ id }: { id: string }) {
  const { pending, run } = useAction();
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => deleteAdjustmentAction(id))}>
      Remove
    </Button>
  );
}

export function ThirteenthButton({ year }: { year: number }) {
  const { pending, run } = useAction();
  return (
    <Button disabled={pending} onClick={() => run(() => computeThirteenthAction(year))}>
      <Calculator data-icon="inline-start" /> Compute {year} 13th month
    </Button>
  );
}

export function SettingSelect({ settingKey, value, options, label }: { settingKey: string; value: string; options: Array<{ value: string; label: string }>; label: string }) {
  const { pending, run } = useAction();
  const id = `set-${settingKey.replace(/\W/g, "-")}`;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className={selectCls} defaultValue={value} disabled={pending} onChange={(e) => run(() => saveSettingAction(settingKey, e.target.value))}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
