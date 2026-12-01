"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { addApplicantAction, applyAction, moveApplicantAction, saveApplicantNotesAction, saveOpeningAction, scheduleInterviewAction, type RecResult } from "../recruitment-actions";

const field = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9";
const lbl = "block space-y-1.5 text-sm font-medium";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<RecResult>, after?: (r: RecResult) => void) =>
      start(async () => {
        const r = await fn();
        if (r.ok) {
          if (r.message) toast.success(r.message);
          after?.(r);
          router.refresh();
        } else toast.error(r.error ?? "Something went wrong.");
      }),
  };
}

export function OpeningForm({ departments, initial }: { departments: Array<{ id: string; name: string }>; initial?: { id: string; title: string; departmentId: string | null; description: string | null; isOpen: boolean } }) {
  const { pending, run } = useRun();
  const [v, setV] = useState({ title: initial?.title ?? "", departmentId: initial?.departmentId ?? "", description: initial?.description ?? "", isOpen: initial?.isOpen ?? true });
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveOpeningAction({ id: initial?.id, ...v }), () => !initial && setV({ title: "", departmentId: "", description: "", isOpen: true }));
      }}
    >
      <label className={lbl}>
        Position title
        <input className={field} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} required />
      </label>
      <label className={lbl}>
        Department
        <select className={field} value={v.departmentId} onChange={(e) => setV({ ...v, departmentId: e.target.value })}>
          <option value="">—</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      <label className={`${lbl} sm:col-span-2`}>
        Description and requirements (shown on the careers page)
        <textarea className="min-h-24 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </label>
      {initial ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={v.isOpen} onChange={(e) => setV({ ...v, isOpen: e.target.checked })} /> Accepting applications
        </label>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {initial ? "Save opening" : "Post opening"}
        </Button>
      </div>
    </form>
  );
}

export function AddApplicantForm({ openingId }: { openingId: string }) {
  const { pending, run } = useRun();
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("jobOpeningId", openingId);
        run(() => addApplicantAction(fd), () => setKey((k) => k + 1));
      }}
    >
      <label className={lbl}>
        Name
        <input name="name" className={field} required />
      </label>
      <label className={lbl}>
        E-mail
        <input name="email" type="email" className={field} />
      </label>
      <label className={lbl}>
        Mobile
        <input name="phone" className={field} />
      </label>
      <label className={lbl}>
        Résumé (PDF or photo)
        <input name="resume" type="file" accept="application/pdf,image/*" className="block text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5" />
      </label>
      <div>
        <Button type="submit" disabled={pending}>
          Add applicant
        </Button>
      </div>
    </form>
  );
}

const STAGE_LABEL: Record<string, string> = { APPLIED: "Applied", SCREENING: "Screening", INTERVIEW: "Interview", OFFER: "Offer", REJECTED: "Rejected" };

export function ApplicantControls({ id, name, stage, notes, interviewAt }: { id: string; name: string; stage: string; notes: string; interviewAt: string }) {
  const { pending, run } = useRun();
  const [n, setN] = useState(notes);
  const [at, setAt] = useState(interviewAt);
  const [place, setPlace] = useState("CPPMI office");
  return (
    <div className="space-y-2">
      <label className="block space-y-1 text-xs font-medium">
        Stage
        <select aria-label={`Stage for ${name}`} className={field} value={stage} disabled={pending} onChange={(e) => run(() => moveApplicantAction(id, e.target.value))}>
          {Object.entries(STAGE_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary className="cursor-pointer text-xs font-medium">Interview and notes</summary>
        <div className="mt-2 space-y-2">
          <label className="block space-y-1 text-xs font-medium">
            Interview
            <input aria-label={`Interview time for ${name}`} type="datetime-local" className={field} value={at} onChange={(e) => setAt(e.target.value)} />
          </label>
          <input aria-label={`Interview place for ${name}`} className={field} value={place} onChange={(e) => setPlace(e.target.value)} />
          <Button size="sm" variant="outline" disabled={pending || !at} onClick={() => run(() => scheduleInterviewAction(id, at, place))}>
            Schedule interview
          </Button>
          <textarea aria-label={`Notes on ${name}`} className="min-h-16 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={n} onChange={(e) => setN(e.target.value)} />
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => saveApplicantNotesAction(id, n))}>
            Save notes
          </Button>
        </div>
      </details>
    </div>
  );
}

/** Public careers application (no sign-in). */
export function ApplyForm({ openingId, title }: { openingId: string; title: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<RecResult | null>(null);
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      className="grid gap-3 sm:grid-cols-2"
      aria-label={`Apply for ${title}`}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("jobOpeningId", openingId);
        start(async () => {
          const r = await applyAction(fd);
          setMsg(r);
          if (r.ok) setKey((k) => k + 1);
        });
      }}
    >
      <label className={lbl}>
        Full name
        <input name="name" className={field} required autoComplete="name" />
      </label>
      <label className={lbl}>
        Mobile
        <input name="phone" className={field} inputMode="tel" autoComplete="tel" />
      </label>
      <label className={lbl}>
        E-mail
        <input name="email" type="email" className={field} autoComplete="email" />
      </label>
      <label className={lbl}>
        Résumé (PDF or photo, up to 10 MB)
        <input name="resume" type="file" accept="application/pdf,image/*" className="block text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5" />
      </label>
      <label className={`${lbl} sm:col-span-2`}>
        Anything we should know? (optional)
        <textarea name="notes" maxLength={2000} className="min-h-20 w-full rounded-lg border border-input bg-transparent p-2 text-sm" />
      </label>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <label className="flex items-start gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="consent" className="mt-1 size-4" required />
        <span>I agree that COVERALL (CPPMI) may use these details to process my application, under the Data Privacy Act (RA 10173). [CONFIRM privacy notice wording]</span>
      </label>
      {msg ? (
        <p role={msg.ok ? "status" : "alert"} className={`text-sm sm:col-span-2 ${msg.ok ? "text-success" : "text-danger"}`}>
          {msg.ok ? msg.message : msg.error}
        </p>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending} className="min-h-11">
          Send application
        </Button>
      </div>
    </form>
  );
}
