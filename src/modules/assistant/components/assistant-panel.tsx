"use client";

import { Sparkles } from "lucide-react";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

import { askAction } from "../actions";

interface Turn {
  q: string;
  a: string;
  source?: "pinta" | "claude";
  error?: boolean;
}

/** Side panel: questions answered only from Pinta data the user may see. */
export function AssistantPanel({ examples }: { examples: string[] }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const ask = (text: string) => {
    // Clear the box now, so a question typed while this one is answered isn't wiped
    setQ("");
    start(async () => {
      const r = await askAction(text);
      setTurns((t) => [...t, { q: text, a: r.ok ? (r.answer ?? "") : (r.error ?? "Something went wrong."), source: r.source, error: !r.ok }]);
      if (!r.ok) setQ((cur) => cur || text);
    });
  };
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="ghost" size="icon" aria-label="Ask Pinta" className="size-9" />}>
        <Sparkles />
      </SheetTrigger>
      <SheetContent side="right" className="flex w-full flex-col gap-0 sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Ask Pinta</SheetTitle>
          <SheetDescription>Answers come only from Pinta data you&apos;re allowed to see. Every question is logged.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-2" aria-live="polite">
          {turns.length === 0 ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Try:</p>
              {examples.map((e) => (
                <button key={e} type="button" className="block min-h-11 w-full rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => ask(e)} disabled={pending}>
                  {e}
                </button>
              ))}
            </div>
          ) : null}
          {turns.map((t, i) => (
            <div key={i} className="space-y-1">
              <p className="ml-8 rounded-lg bg-muted px-3 py-2 text-sm">{t.q}</p>
              <div className={`mr-8 rounded-lg border px-3 py-2 text-sm whitespace-pre-line ${t.error ? "border-danger/40 text-danger" : ""}`}>
                {t.a}
                {t.source === "claude" ? <span className="mt-1 block text-[11px] text-muted-foreground">Worded by Claude from Pinta data. Check before you act on it.</span> : null}
              </div>
            </div>
          ))}
          {pending ? <p className="text-sm text-muted-foreground">Looking it up…</p> : null}
        </div>
        <form
          className="flex gap-2 border-t p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) ask(q.trim());
          }}
        >
          <input aria-label="Your question" className="h-11 flex-1 rounded-lg border border-input bg-transparent px-3 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about leads, jobs, stock, leave…" maxLength={1000} />
          <Button type="submit" disabled={pending || !q.trim()} className="min-h-11">
            Ask
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
