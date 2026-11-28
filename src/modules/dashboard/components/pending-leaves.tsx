"use client";

import { Check, Paperclip, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  approveLeaveAction,
  bulkApproveLeaveAction,
  denyLeaveAction,
  getLeaveContextAction,
} from "@/modules/leave/actions";

import type { PendingLeave } from "../queries";

type Context = Awaited<ReturnType<typeof getLeaveContextAction>>;

const fmt = (ymd: string) =>
  new Date(`${ymd}T12:00:00+08:00`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    timeZone: "Asia/Manila",
  });
const range = (l: { start: string; end: string }) =>
  l.start === l.end ? fmt(l.start) : `${fmt(l.start)} – ${fmt(l.end)}`;

export function PendingLeavesTable({
  leaves,
  compact = false,
}: {
  leaves: PendingLeave[];
  compact?: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const [denying, setDenying] = useState<PendingLeave | null>(null);
  const [note, setNote] = useState("");
  const [detail, setDetail] = useState<PendingLeave | null>(null);
  const [context, setContext] = useState<Context | null>(null);

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.error ?? "Something went wrong");
      setSelected(new Set());
      router.refresh();
    });

  const openDetail = (l: PendingLeave) => {
    setDetail(l);
    setContext(null);
    void getLeaveContextAction(l.id).then(setContext);
  };

  const allChecked = leaves.length > 0 && selected.size === leaves.length;

  if (!leaves.length) {
    return (
      <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
        No leave requests waiting. Nice.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {selected.size > 0 && !compact ? (
        <div className="flex items-center justify-between rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground">
          <span>{selected.size} selected</span>
          <Button
            size="sm"
            disabled={pending}
            onClick={() => run(() => bulkApproveLeaveAction([...selected]))}
          >
            <Check data-icon="inline-start" /> Approve selected
          </Button>
        </div>
      ) : null}
      {compact ? (
        <ul className="divide-y">
          {leaves.map((l) => (
            <li key={l.id} className="py-3 first:pt-0">
              <button type="button" onClick={() => openDetail(l)} className="w-full text-left">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium">{l.employeeName}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {l.days} day{l.days === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {l.type} · {range(l)}
                  {l.balanceAfter !== null ? ` · ${l.balanceAfter} left after` : ""}
                </p>
                {l.reason ? (
                  <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground italic">
                    “{l.reason}”
                  </p>
                ) : null}
              </button>
              <div className="mt-2 flex gap-1.5">
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() => run(() => approveLeaveAction(l.id))}
                  aria-label={`Approve ${l.employeeName}`}
                >
                  <Check data-icon="inline-start" /> Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    setNote("");
                    setDenying(l);
                  }}
                  aria-label={`Deny ${l.employeeName}`}
                >
                  <X data-icon="inline-start" /> Deny
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label="Select all"
                    checked={allChecked}
                    onCheckedChange={(v) =>
                      setSelected(v ? new Set(leaves.map((l) => l.id)) : new Set())
                    }
                  />
                </TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead className="text-right">Days</TableHead>
                <TableHead className="text-right">Balance after</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead className="text-right">Decision</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leaves.map((l) => (
                <TableRow key={l.id} className="cursor-pointer" onClick={() => openDetail(l)}>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      aria-label={`Select ${l.employeeName}`}
                      checked={selected.has(l.id)}
                      onCheckedChange={(v) =>
                        setSelected((s) => {
                          const n = new Set(s);
                          if (v) n.add(l.id);
                          else n.delete(l.id);
                          return n;
                        })
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{l.employeeName}</div>
                    <div className="text-xs text-muted-foreground">{l.department}</div>
                  </TableCell>
                  <TableCell>{l.type}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {range(l)}
                    {l.halfDay ? (
                      <span className="text-muted-foreground"> · {l.halfDay}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{l.days}</TableCell>
                  <TableCell
                    className={`text-right tabular-nums ${l.balanceAfter !== null && l.balanceAfter < 0 ? "font-semibold text-danger" : ""}`}
                  >
                    {l.balanceAfter === null ? "—" : l.balanceAfter}
                  </TableCell>
                  <TableCell className="max-w-48">
                    <span className="line-clamp-1">{l.reason ?? "—"}</span>
                    {l.attachment ? (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Paperclip className="size-3" /> {l.attachment.originalName}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell
                    className="text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex gap-1">
                      <Button
                        size="sm"
                        disabled={pending}
                        onClick={() => run(() => approveLeaveAction(l.id))}
                        aria-label={`Approve ${l.employeeName}`}
                      >
                        <Check data-icon="inline-start" /> Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => {
                          setNote("");
                          setDenying(l);
                        }}
                        aria-label={`Deny ${l.employeeName}`}
                      >
                        <X data-icon="inline-start" /> Deny
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={Boolean(denying)} onOpenChange={(o) => !o && setDenying(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deny leave request?</DialogTitle>
            <DialogDescription>
              {denying ? `${denying.employeeName} · ${denying.type} · ${range(denying)}` : null}.
              The employee sees your note.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="deny-note">Note to the employee</Label>
            <Textarea
              id="deny-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Two applicators from the same crew are already off on those dates."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDenying(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending || note.trim().length < 3}
              onClick={() => {
                const target = denying!;
                setDenying(null);
                run(() => denyLeaveAction(target.id, note));
              }}
            >
              Deny leave
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Sheet open={Boolean(detail)} onOpenChange={(o) => !o && setDetail(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {detail ? (
            <>
              <SheetHeader>
                <SheetTitle>{detail.employeeName}</SheetTitle>
                <SheetDescription>
                  {detail.type} · {range(detail)} · {detail.days} day{detail.days === 1 ? "" : "s"}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-6 px-4 pb-6">
                {detail.reason ? (
                  <p className="rounded-lg bg-muted p-3 text-sm">{detail.reason}</p>
                ) : null}
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Who else is off on these dates</h3>
                  {!context ? (
                    <p className="text-sm text-muted-foreground">Loading…</p>
                  ) : context.overlapping.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nobody else is on leave.</p>
                  ) : (
                    <ul className="space-y-1.5 text-sm">
                      {context.overlapping.map((o) => (
                        <li key={o.id} className="flex items-center justify-between gap-2">
                          <span>
                            {o.name} <span className="text-muted-foreground">· {o.department}</span>
                            {o.sameDepartment ? (
                              <span className="ml-1 text-xs font-medium text-warning">
                                same department
                              </span>
                            ) : null}
                          </span>
                          <StatusBadge status={o.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Leave history</h3>
                  {!context ? null : context.history.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No earlier leave.</p>
                  ) : (
                    <ul className="space-y-1.5 text-sm">
                      {context.history.map((h) => (
                        <li key={h.id} className="flex items-center justify-between gap-2">
                          <span>
                            {h.type} · {range(h)}{" "}
                            <span className="text-muted-foreground">({h.days}d)</span>
                          </span>
                          <StatusBadge status={h.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <div className="flex gap-2">
                  <Button
                    className="flex-1"
                    disabled={pending}
                    onClick={() => {
                      const id = detail.id;
                      setDetail(null);
                      run(() => approveLeaveAction(id));
                    }}
                  >
                    Approve
                  </Button>
                  <Button
                    className="flex-1"
                    variant="outline"
                    onClick={() => {
                      const d = detail;
                      setDetail(null);
                      setNote("");
                      setDenying(d);
                    }}
                  >
                    Deny
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
