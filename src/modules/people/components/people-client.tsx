"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import {
  addAssetAction,
  addTrainingAction,
  deleteTrainingAction,
  issueAssetAction,
  reportIncidentAction,
  returnAssetAction,
  saveReviewAction,
  saveSelfReviewAction,
  savePositionKpisAction,
  setJobCertificationsAction,
  startCycleAction,
  type PeopleResult,
} from "../actions";
import { CERTIFICATIONS, overallRating, suggestRating, type KpiScore, type KpiTemplate } from "../kpi";

const field = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9";
const lbl = "block space-y-1.5 text-sm font-medium";
const fileInput = "block text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<PeopleResult>, after?: () => void) =>
      start(async () => {
        const r = await fn();
        if (r.ok) {
          if (r.message) toast.success(r.message);
          after?.();
          router.refresh();
        } else toast.error(r.error ?? "Something went wrong.");
      }),
  };
}

function FormShell({ action, children, className, button }: { action: (fd: FormData) => Promise<PeopleResult>; children: React.ReactNode; className?: string; button: string }) {
  const { pending, run } = useRun();
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      className={className ?? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:items-end"}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(() => action(fd), () => setKey((k) => k + 1));
      }}
    >
      {children}
      <div>
        <Button type="submit" disabled={pending} className="min-h-11">
          {button}
        </Button>
      </div>
    </form>
  );
}

// ── Performance ─────────────────────────────────────────────────────────────

export function StartCycle({ suggested }: { suggested: string }) {
  const { pending, run } = useRun();
  const [c, setC] = useState(suggested);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className={lbl}>
        Cycle name
        <input className={`${field} w-48`} value={c} onChange={(e) => setC(e.target.value)} />
      </label>
      <Button disabled={pending} onClick={() => confirm(`Open "${c}" reviews for every regular employee?`) && run(() => startCycleAction(c))}>
        Start review cycle
      </Button>
    </div>
  );
}

export function KpiEditor({ positionId, title, initial }: { positionId: string; title: string; initial: KpiTemplate[] }) {
  const { pending, run } = useRun();
  const [rows, setRows] = useState(initial);
  return (
    <div className="space-y-2">
      {rows.map((k, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto_auto] sm:items-center">
          <input aria-label={`${title} KPI ${i + 1}`} className={field} value={k.label} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value, key: x.key || e.target.value.toLowerCase().replace(/\W+/g, "-").slice(0, 30) } : x)))} />
          <input aria-label={`${title} KPI ${i + 1} unit`} className={field} value={k.unit} placeholder="unit" onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)))} />
          <input aria-label={`${title} KPI ${i + 1} target`} className={field} inputMode="decimal" value={k.target} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, target: Number(e.target.value) || 0 } : x)))} />
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" className="size-4" checked={Boolean(k.lowerIsBetter)} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, lowerIsBetter: e.target.checked } : x)))} /> lower is better
          </label>
          <Button size="icon" variant="ghost" aria-label={`Remove ${title} KPI ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={() => setRows([...rows, { key: "", label: "", unit: "", target: 0 }])}>
          <Plus data-icon="inline-start" /> KPI
        </Button>
        <Button size="sm" disabled={pending} onClick={() => run(() => savePositionKpisAction(positionId, rows.filter((r) => r.label.trim())))}>
          Save KPIs for {title}
        </Button>
      </div>
    </div>
  );
}

export function ReviewEditor({ id, initial, managerReview, rating, completed, hints }: { id: string; initial: KpiScore[]; managerReview: string; rating: number | null; completed: boolean; hints: Record<string, number | null> }) {
  const { pending, run } = useRun();
  const [kpis, setKpis] = useState<KpiScore[]>(initial.map((k) => ({ ...k, actual: k.actual ?? hints[k.key] ?? null })));
  const [text, setText] = useState(managerReview);
  const [overall, setOverall] = useState<number | null>(rating);
  const auto = overallRating(kpis.map((k) => ({ ...k, rating: k.rating ?? suggestRating(k, k.actual) })));
  const save = (complete: boolean) => run(() => saveReviewAction({ id, kpis, managerReview: text, rating: overall, complete }));
  return (
    <div className="space-y-4">
      {kpis.length ? (
        <div className="space-y-2">
          {kpis.map((k, i) => (
            <div key={k.key} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr] sm:items-end">
              <p className="text-sm">
                <span className="font-medium">{k.label}</span>
                <span className="block text-xs text-muted-foreground">
                  target {k.target} {k.unit}
                  {k.lowerIsBetter ? " (lower is better)" : ""}
                  {hints[k.key] !== undefined && hints[k.key] !== null ? ` · from Pinta: ${hints[k.key]}` : ""}
                </span>
              </p>
              <label className="block space-y-1 text-xs font-medium">
                Actual
                <input aria-label={`${k.label} actual`} className={field} inputMode="decimal" disabled={completed} value={k.actual ?? ""} onChange={(e) => setKpis(kpis.map((x, j) => (j === i ? { ...x, actual: e.target.value === "" ? null : Number(e.target.value) } : x)))} />
              </label>
              <label className="block space-y-1 text-xs font-medium">
                Rating (suggested {suggestRating(k, k.actual) ?? "—"})
                <select aria-label={`${k.label} rating`} className={field} disabled={completed} value={k.rating ?? ""} onChange={(e) => setKpis(kpis.map((x, j) => (j === i ? { ...x, rating: e.target.value ? Number(e.target.value) : null } : x)))}>
                  <option value="">Use suggested</option>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">This position has no KPIs yet; set them under KPI templates.</p>
      )}
      <label className={lbl}>
        Manager&apos;s review
        <textarea className="min-h-28 w-full rounded-lg border border-input bg-transparent p-2 text-sm" disabled={completed} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <label className={lbl}>
        Overall rating (1–5){auto ? `, from the KPIs: ${auto}` : ""}
        <select className={`${field} w-40`} disabled={completed} value={overall ?? ""} onChange={(e) => setOverall(e.target.value ? Number(e.target.value) : null)}>
          <option value="">{auto ? `Use ${auto}` : "Pick…"}</option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      {completed ? null : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={pending} onClick={() => save(false)}>
            Save draft
          </Button>
          <Button disabled={pending} onClick={() => save(true)}>
            Complete review
          </Button>
        </div>
      )}
    </div>
  );
}

export function SelfReviewForm({ id, initial }: { id: string; initial: string }) {
  const { pending, run } = useRun();
  const [t, setT] = useState(initial);
  return (
    <div className="space-y-3">
      <label className={lbl}>
        Your self-review: what went well, what was hard, what you want to learn
        <textarea className="min-h-36 w-full rounded-lg border border-input bg-transparent p-2 text-base" value={t} onChange={(e) => setT(e.target.value)} />
      </label>
      <Button className="min-h-11" disabled={pending || t.trim().length < 10} onClick={() => run(() => saveSelfReviewAction(id, t))}>
        Save self-review
      </Button>
    </div>
  );
}

// ── Training ────────────────────────────────────────────────────────────────

export function TrainingForm({ employees }: { employees: Array<{ id: string; label: string }> }) {
  return (
    <FormShell action={addTrainingAction} button="Record certificate">
      <label className={lbl}>
        Employee
        <select name="employeeId" className={field} required>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        Certificate
        <select name="certification" className={field}>
          {CERTIFICATIONS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        Training title and provider
        <input name="title" className={field} required />
      </label>
      <label className={lbl}>
        Issued on
        <input name="issuedOn" type="date" className={field} required />
      </label>
      <label className={lbl}>
        Expires on (blank if it doesn&apos;t)
        <input name="expiresOn" type="date" className={field} />
      </label>
      <label className={lbl}>
        Copy of the certificate
        <input name="file" type="file" accept="application/pdf,image/*" className={fileInput} />
      </label>
    </FormShell>
  );
}

export function DeleteTraining({ id, label }: { id: string; label: string }) {
  const { pending, run } = useRun();
  return (
    <Button size="sm" variant="ghost" disabled={pending} aria-label={`Remove ${label}`} onClick={() => confirm(`Remove ${label}?`) && run(() => deleteTrainingAction(id))}>
      Remove
    </Button>
  );
}

export function JobCertifications({ jobId, current }: { jobId: string; current: string[] }) {
  const { pending, run } = useRun();
  const [sel, setSel] = useState(new Set(current));
  return (
    <div className="space-y-2">
      <div className="grid gap-1 sm:grid-cols-2">
        {CERTIFICATIONS.map(([k, l]) => (
          <label key={k} className="flex min-h-9 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={sel.has(k)}
              onChange={(e) =>
                setSel((s) => {
                  const n = new Set(s);
                  if (e.target.checked) n.add(k);
                  else n.delete(k);
                  return n;
                })
              }
            />
            {l}
          </label>
        ))}
      </div>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setJobCertificationsAction(jobId, [...sel]))}>
        Save required certificates
      </Button>
    </div>
  );
}

// ── Incidents ───────────────────────────────────────────────────────────────

export function IncidentForm({ jobs, now }: { jobs: Array<{ id: string; label: string }>; now: string }) {
  return (
    <FormShell action={reportIncidentAction} button="Send report" className="grid gap-3 sm:grid-cols-2">
      <label className={lbl}>
        What happened?
        <select name="kind" className={field}>
          <option value="NEAR_MISS">Near miss (no one hurt)</option>
          <option value="INCIDENT">Incident (injury or damage)</option>
        </select>
      </label>
      <label className={lbl}>
        When
        <input name="occurredAt" type="datetime-local" defaultValue={now} className={field} required />
      </label>
      <label className={lbl}>
        Job (optional)
        <select name="jobOrderId" className={field}>
          <option value="">Not on a job</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.label}
            </option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        Photos
        <input name="photos" type="file" accept="image/*" capture="environment" multiple className={fileInput} />
      </label>
      <label className={`${lbl} sm:col-span-2`}>
        Describe it
        <textarea name="description" className="min-h-24 w-full rounded-lg border border-input bg-transparent p-2 text-base" required minLength={10} />
      </label>
      <label className={`${lbl} sm:col-span-2`}>
        What was done right away (optional)
        <textarea name="actions" className="min-h-16 w-full rounded-lg border border-input bg-transparent p-2 text-base" />
      </label>
    </FormShell>
  );
}

// ── Assets ──────────────────────────────────────────────────────────────────

export function AssetForm() {
  return (
    <FormShell action={addAssetAction} button="Add asset">
      <label className={lbl}>
        Tag
        <input name="tag" className={field} required placeholder="PPE-0001" />
      </label>
      <label className={lbl}>
        Name
        <input name="name" className={field} required />
      </label>
      <label className={lbl}>
        Category
        <select name="category" className={field}>
          {["PPE", "TOOL", "PHONE", "UNIFORM", "LAPTOP", "VEHICLE", "OTHER"].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        Serial no.
        <input name="serialNo" className={field} />
      </label>
      <label className={lbl}>
        Cost (₱)
        <input name="cost" className={field} inputMode="decimal" />
      </label>
    </FormShell>
  );
}

export function IssueAsset({ assetId, label, employees }: { assetId: string; label: string; employees: Array<{ id: string; label: string }> }) {
  const { pending, run } = useRun();
  const [emp, setEmp] = useState("");
  return (
    <div className="flex flex-wrap gap-2">
      <select aria-label={`Issue ${label} to`} className={`${field} w-56`} value={emp} onChange={(e) => setEmp(e.target.value)}>
        <option value="">Issue to…</option>
        {employees.map((e) => (
          <option key={e.id} value={e.id}>
            {e.label}
          </option>
        ))}
      </select>
      <Button size="sm" variant="outline" disabled={pending || !emp} onClick={() => run(() => issueAssetAction(assetId, emp))}>
        Issue
      </Button>
    </div>
  );
}

export function ReturnAsset({ assignmentId, label }: { assignmentId: string; label: string }) {
  const { pending, run } = useRun();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      aria-label={`Record return of ${label}`}
      onClick={() => {
        const c = prompt("Condition on return?", "Good");
        if (c !== null) run(() => returnAssetAction(assignmentId, c));
      }}
    >
      Record return
    </Button>
  );
}
