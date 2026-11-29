"use client";

import { CalendarX, Info } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { fileLeaveAction, previewLeaveAction } from "../actions";

type Preview = Awaited<ReturnType<typeof previewLeaveAction>>;
const selectCls = "bg-background h-10 w-full rounded-lg border px-3 text-sm";
const fmt = (ymd: string) => new Date(`${ymd}T12:00:00+08:00`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric" });

export function FileLeaveForm({ types, today }: { types: Array<{ id: string; name: string; note: string | null }>; today: string }) {
  const router = useRouter();
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [halfDay, setHalfDay] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, startTransition] = useTransition();
  const single = start === end;

  useEffect(() => {
    if (!typeId || !start || !end) return;
    let alive = true;
    void previewLeaveAction({ leaveTypeId: typeId, start, end, halfDay: single && halfDay ? (halfDay as "AM") : null }).then((p) => alive && setPreview(p));
    return () => {
      alive = false;
    };
  }, [typeId, start, end, halfDay, single]);

  const blocked = preview?.ok && !preview.unlimited && (preview.balanceAfter ?? 0) < 0;
  return (
    <form
      className="grid gap-6 lg:grid-cols-[1fr_320px]"
      onSubmit={(e) => {
        // onSubmit (not `action`) so a failed filing keeps what the employee typed
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(async () => {
          const r = await fileLeaveAction(fd);
          if (r.ok) {
            toast.success(r.message ?? "Leave filed");
            router.push("/me/leave");
          } else toast.error(r.error ?? "Couldn't file the leave.");
        });
      }}
    >
      <Card>
        <CardContent className="grid gap-4 py-6 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="lv-type">Leave type</Label>
            <select id="lv-type" name="leaveTypeId" className={selectCls} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            {types.find((t) => t.id === typeId)?.note ? <p className="text-muted-foreground text-xs">{types.find((t) => t.id === typeId)?.note}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lv-start">First day</Label>
            <Input id="lv-start" name="start" type="date" value={start} onChange={(e) => { setStart(e.target.value); if (e.target.value > end) setEnd(e.target.value); }} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lv-end">Last day</Label>
            <Input id="lv-end" name="end" type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} required />
          </div>
          {single ? (
            <div className="space-y-1.5">
              <Label htmlFor="lv-half">Half day</Label>
              <select id="lv-half" name="halfDay" className={selectCls} value={halfDay} onChange={(e) => setHalfDay(e.target.value)}>
                <option value="">Whole day</option>
                <option value="AM">Morning (AM)</option>
                <option value="PM">Afternoon (PM)</option>
              </select>
            </div>
          ) : null}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="lv-reason">Reason</Label>
            <Textarea id="lv-reason" name="reason" placeholder="Optional, but helps HR approve faster" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="lv-file">Attachment (medical certificate, etc.)</Label>
            <Input id="lv-file" name="attachment" type="file" accept="application/pdf,image/*" />
          </div>
        </CardContent>
      </Card>
      <div className="space-y-4">
        <Card>
          <CardContent className="space-y-3 py-5 text-sm">
            {!preview ? (
              <p className="text-muted-foreground">Checking dates…</p>
            ) : !preview.ok ? (
              <p className="text-danger">{preview.error}</p>
            ) : (
              <>
                <p className="text-2xl font-bold tabular-nums">
                  {preview.days} day{preview.days === 1 ? "" : "s"}
                </p>
                {preview.unlimited ? (
                  <p className="text-muted-foreground">Unpaid; no balance is used.</p>
                ) : (
                  <p>
                    Balance {preview.balanceBefore} → <strong className={blocked ? "text-danger" : ""}>{preview.balanceAfter}</strong>
                  </p>
                )}
                {preview.excluded.length ? (
                  <div className="text-muted-foreground flex gap-2 text-xs">
                    <CalendarX className="mt-0.5 size-3.5 shrink-0" />
                    <span>Not counted (rest day or holiday): {preview.excluded.map(fmt).join(", ")}</span>
                  </div>
                ) : null}
                {preview.needsAttachmentAfter !== null && preview.days > (preview.needsAttachmentAfter ?? 0) ? (
                  <p className="text-warning flex gap-2 text-xs">
                    <Info className="mt-0.5 size-3.5 shrink-0" /> Attach a supporting document for more than {preview.needsAttachmentAfter} day(s).
                  </p>
                ) : null}
                {blocked ? <p className="text-danger text-xs">Not enough balance. File the extra days as leave without pay.</p> : null}
              </>
            )}
          </CardContent>
        </Card>
        <Button type="submit" size="lg" className="w-full" disabled={pending || !preview?.ok || blocked || preview.days <= 0}>
          {pending ? "Filing…" : "File leave"}
        </Button>
      </div>
    </form>
  );
}
