"use client";

import { Clock, Lock, PhoneCall, RotateCcw, Send, StickyNote, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import {
  assignAction,
  bookInspectionAction,
  leadStatusAction,
  logCallAction,
  markReadAction,
  mergeCustomerAction,
  replyAction,
  statusAction,
  tagCustomerAction,
  typingAction,
  type ActionResult,
} from "../actions";
import { suggestReplyAction } from "@/modules/assistant/actions";

import { fillCanned } from "../canned";

export const fieldCls =
  "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9";

function useAct() {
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

/** Live updates: refresh the server data every 10 s while the tab is visible. */
export function AutoRefresh({ seconds = 10 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

/** Mark the open thread read once it is shown. */
export function MarkRead({ id, unread }: { id: string; unread: number }) {
  useEffect(() => {
    if (unread > 0) void markReadAction(id);
  }, [id, unread]);
  return null;
}

const EMOJI = ["👍", "🙏", "😊", "✅", "📍", "📞", "🎨", "🏠"];

export interface ComposerProps {
  conversationId: string;
  channel: string;
  canReply: boolean;
  windowOpen: boolean;
  windowLabel: string | null;
  vars: Record<string, string | null>;
  canned: Array<{ id: string; title: string; body: string; channel: string | null }>;
  templates: Array<{ name: string; language: string }>;
  tdsLinks: Array<{ label: string; url: string }>;
  /** Stage 13: the Pinta assistant can draft a reply (the agent reviews it) */
  assistant?: boolean;
}

export function Composer(p: ComposerProps) {
  const { pending, run } = useAct();
  const [body, setBody] = useState("");
  const [note, setNote] = useState(!p.canReply);
  const [template, setTemplate] = useState("");
  const lastPing = useRef(0);
  const needTemplate = p.channel === "WHATSAPP" && !p.windowOpen && !note;
  const ping = () => {
    if (Date.now() - lastPing.current > 5_000) {
      lastPing.current = Date.now();
      void typingAction(p.conversationId);
    }
  };
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const [drafting, startDraft] = useTransition();
  const suggest = () =>
    startDraft(async () => {
      const r = await suggestReplyAction(p.conversationId);
      if (!r.ok) return void toast.error(r.error ?? "Couldn't draft a reply.");
      setBody(r.answer ?? "");
      setNote(false);
      setDraftNote(r.source === "claude" ? "Draft written by Claude from this conversation and the product catalog. Read and edit it before sending." : "Draft from Pinta (canned replies and the catalog). Read and edit it before sending.");
    });
  const send = (close: boolean) => {
    const t = p.templates.find((x) => `${x.name}|${x.language}` === template);
    run(() => replyAction(p.conversationId, { body, internalNote: note, close, template: needTemplate && t ? { name: t.name, language: t.language, params: [p.vars.firstName ?? ""] } : null }), () => {
      setBody("");
      setDraftNote(null);
    });
  };
  return (
    <div className={cn("space-y-2 rounded-xl border p-3", note && "border-warning/50 bg-warning/5")}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex min-h-9 items-center gap-1.5">
          <input type="checkbox" className="size-4" checked={note} disabled={!p.canReply} onChange={(e) => setNote(e.target.checked)} /> Internal note (staff only)
        </label>
        {p.windowLabel && !note ? (
          <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5", p.windowOpen ? "bg-info/10 text-info" : "bg-warning/15 text-warning")}>
            <Clock className="size-3" aria-hidden /> {p.windowLabel}
          </span>
        ) : null}
        {!p.canReply ? <span className="text-muted-foreground">This channel isn&apos;t connected yet; notes only.</span> : null}
      </div>
      {needTemplate ? (
        <label className="block space-y-1 text-sm font-medium">
          Approved template
          <select className={fieldCls} value={template} onChange={(e) => setTemplate(e.target.value)}>
            <option value="">Pick a template…</option>
            {p.templates.map((t) => (
              <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>
                {t.name} ({t.language})
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <textarea
        aria-label={note ? "Internal note" : "Reply"}
        className="min-h-24 w-full resize-y rounded-lg border border-input bg-transparent p-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        placeholder={needTemplate ? "Optional note for the log (the template is sent)" : note ? "Visible to staff only" : "Write a reply…"}
        value={body}
        onChange={(e) => {
          setBody(e.target.value);
          ping();
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") send(false);
        }}
      />
      {draftNote ? (
        <p role="status" className="text-xs font-medium text-warning">
          {draftNote}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {p.assistant && p.canReply ? (
          <Button type="button" size="sm" variant="outline" disabled={drafting} onClick={suggest}>
            {drafting ? "Drafting…" : "Suggest a reply"}
          </Button>
        ) : null}
        {p.canned.length ? (
          <select aria-label="Insert canned reply" className={`${fieldCls} w-44`} value="" onChange={(e) => {
            const c = p.canned.find((x) => x.id === e.target.value);
            if (c) setBody((b) => `${b}${b ? "\n" : ""}${fillCanned(c.body, p.vars)}`);
          }}>
            <option value="">Canned reply…</option>
            {p.canned.filter((c) => !c.channel || c.channel === p.channel).map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        ) : null}
        {p.tdsLinks.length ? (
          <select aria-label="Insert data sheet link" className={`${fieldCls} w-44`} value="" onChange={(e) => e.target.value && setBody((b) => `${b}${b ? "\n" : ""}${e.target.value}`)}>
            <option value="">Data sheet (TDS)…</option>
            {p.tdsLinks.map((t) => (
              <option key={t.url} value={`${t.label}: ${t.url}`}>
                {t.label}
              </option>
            ))}
          </select>
        ) : null}
        <div className="flex" role="group" aria-label="Emoji">
          {EMOJI.map((e) => (
            <button key={e} type="button" className="min-h-9 min-w-9 rounded-md text-base hover:bg-muted" aria-label={`Insert ${e}`} onClick={() => setBody((b) => b + e)}>
              {e}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" disabled={pending || (!body.trim() && !(needTemplate && template))} onClick={() => send(true)}>
            Send and close
          </Button>
          <Button disabled={pending || (!body.trim() && !(needTemplate && template))} onClick={() => send(false)}>
            {note ? <StickyNote data-icon="inline-start" /> : <Send data-icon="inline-start" />} {note ? "Add note" : "Send"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ThreadControls({ id, status, assigneeId, agents }: { id: string; status: string; assigneeId: string | null; agents: Array<{ id: string; name: string | null }> }) {
  const { pending, run } = useAct();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Assigned to" className={`${fieldCls} w-44`} value={assigneeId ?? ""} disabled={pending} onChange={(e) => run(() => assignAction(id, e.target.value || null))}>
        <option value="">Unassigned</option>
        {agents.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      {status === "CLOSED" || status === "SNOOZED" ? (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => statusAction(id, "OPEN"))}>
          <RotateCcw data-icon="inline-start" /> Reopen
        </Button>
      ) : (
        <>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => statusAction(id, "SNOOZED", 24))}>
            <Clock data-icon="inline-start" /> Snooze 1 day
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => statusAction(id, "CLOSED"))}>
            <Lock data-icon="inline-start" /> Close
          </Button>
        </>
      )}
    </div>
  );
}

export function LeadStatusSelect({ leadId, status }: { leadId: string; status: string }) {
  const { pending, run } = useAct();
  return (
    <select
      aria-label="Lead status"
      className={`${fieldCls} w-40`}
      value={status}
      disabled={pending}
      onChange={(e) => {
        const s = e.target.value;
        if (s === "LOST") {
          const reason = prompt("Why was this lead lost?");
          if (!reason) return;
          run(() => leadStatusAction(leadId, s, reason));
        } else run(() => leadStatusAction(leadId, s));
      }}
    >
      {["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST"].map((s) => (
        <option key={s} value={s}>
          {s.charAt(0) + s.slice(1).toLowerCase()}
        </option>
      ))}
    </select>
  );
}

export function BookInspection({ leadId, today }: { leadId: string; today: string }) {
  const { pending, run } = useAct();
  const [day, setDay] = useState(today);
  const [time, setTime] = useState("09:00");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="block space-y-1 text-xs font-medium">
        Inspection date
        <input type="date" className={`${fieldCls} w-40`} value={day} min={today} onChange={(e) => setDay(e.target.value)} />
      </label>
      <label className="block space-y-1 text-xs font-medium">
        Time
        <input type="time" className={`${fieldCls} w-28`} value={time} onChange={(e) => setTime(e.target.value)} />
      </label>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => bookInspectionAction(leadId, day, time))}>
        Book inspection
      </Button>
    </div>
  );
}

export function TagEditor({ customerId, tags }: { customerId: string; tags: string[] }) {
  const { pending, run } = useAct();
  const [value, setValue] = useState(tags.join(", "));
  return (
    <div className="flex gap-2">
      <input aria-label="Customer tags" className={fieldCls} value={value} onChange={(e) => setValue(e.target.value)} placeholder="roof, contractor, repeat" />
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => tagCustomerAction(customerId, value.split(",").map((t) => t.trim()).filter(Boolean)))}>
        Save
      </Button>
    </div>
  );
}

export function MergeButton({ fromId, intoId, label }: { fromId: string; intoId: string; label: string }) {
  const { pending, run } = useAct();
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => confirm(`Merge ${label} into this customer? Their conversations, leads and orders move here.`) && run(() => mergeCustomerAction(fromId, intoId))}>
      Merge {label}
    </Button>
  );
}

export function LogCallDialog() {
  const { pending, run } = useAct();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" />}>
        <PhoneCall data-icon="inline-start" /> Log a call
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Log a call or walk-in</DialogTitle>
          <DialogDescription>Creates a conversation and a lead so the inquiry is tracked like the others.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            run(() => logCallAction(fd), (r) => {
              setOpen(false);
              if (r.id) router.push(`/engineering/inbox?c=${r.id}`);
            });
          }}
        >
          <label className="block space-y-1.5 text-sm font-medium">
            Name
            <input name="name" className={fieldCls} required />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            Mobile or landline
            <input name="phone" className={fieldCls} inputMode="tel" />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            Email
            <input name="email" type="email" className={fieldCls} />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            What they need
            <textarea name="notes" className="min-h-20 w-full rounded-lg border border-input bg-transparent p-2 text-sm" required />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="walkIn" className="size-4" /> Walk-in (not a phone call)
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              <X data-icon="inline-start" /> Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              Log it
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
