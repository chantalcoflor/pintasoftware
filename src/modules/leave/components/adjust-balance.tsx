"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { adjustBalanceAction } from "../actions";

export function AdjustBalanceButton({ balanceId, label }: { balanceId: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [delta, setDelta] = useState("1");
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Adjust ${label}`}>
        Adjust
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust balance</DialogTitle>
            <DialogDescription>{label}. Use a negative number to deduct. Every adjustment is logged with your reason.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="adj-days">Days</Label>
              <Input id="adj-days" inputMode="decimal" value={delta} onChange={(e) => setDelta(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adj-reason">Reason</Label>
              <Input id="adj-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Correction from the 2026 leave sheet" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await adjustBalanceAction(balanceId, Number(delta), reason);
                  if (r.ok) {
                    toast.success(r.message ?? "Adjusted");
                    setOpen(false);
                    router.refresh();
                  } else toast.error(r.error ?? "Couldn't adjust.");
                })
              }
            >
              Save adjustment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
