"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { orderActionAction } from "@/modules/inbox/actions";

const LABEL: Record<string, string> = {
  PAID: "Mark paid",
  CONFIRMED: "Confirm",
  PROCESSING: "Start processing",
  READY_FOR_PICKUP: "Ready for pick-up",
  OUT_FOR_DELIVERY: "Out for delivery",
  COMPLETED: "Complete",
  CANCELLED: "Cancel order",
  REFUNDED: "Refund",
};

const field = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm sm:h-9";

/** Only the transitions the website allows are shown (the same table the website enforces). */
export function OrderActions({ orderNumber, next, canPay, canFee, canManage, canConfirmPayment }: { orderNumber: string; next: string[]; canPay: boolean; canFee: boolean; canManage: boolean; canConfirmPayment: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [notifyCustomer, setNotify] = useState(true);
  const [fee, setFee] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const go = (action: object, after?: () => void) =>
    start(async () => {
      const r = await orderActionAction(orderNumber, action);
      if (r.ok) {
        toast.success(r.message ?? "Done");
        after?.();
        router.refresh();
      } else toast.error(r.error ?? "Couldn't update the order.");
    });
  return (
    <div className="space-y-4">
      {canPay && canConfirmPayment ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-success/30 bg-success/5 p-3">
          <p className="text-sm">Checked the bank transfer, GCash or cash?</p>
          <Button disabled={pending} onClick={() => confirm("Confirm this payment? The customer is emailed a receipt.") && go({ kind: "confirmPayment", note: note || undefined })}>
            Confirm payment
          </Button>
        </div>
      ) : null}
      {canManage && next.length ? (
        <div className="space-y-2">
          <label className="block space-y-1.5 text-sm font-medium">
            Note for the customer (optional)
            <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Please bring a valid ID" />
          </label>
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={notifyCustomer} onChange={(e) => setNotify(e.target.checked)} /> Email the customer
          </label>
          <div className="flex flex-wrap gap-2">
            {next.map((s) => (
              <Button
                key={s}
                variant={s === "CANCELLED" || s === "REFUNDED" ? "outline" : "default"}
                disabled={pending}
                onClick={() => (s !== "CANCELLED" && s !== "REFUNDED") || confirm(`${LABEL[s]}? This can't be undone.`) ? go({ kind: "status", status: s, note: note || undefined, notifyCustomer }, () => setNote("")) : undefined}
              >
                {LABEL[s] ?? s}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {canManage && canFee ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block space-y-1.5 text-sm font-medium">
            Delivery fee (₱) for this quoted zone
            <input className={`${field} w-40`} inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
          </label>
          <Button variant="outline" disabled={pending || !fee} onClick={() => go({ kind: "deliveryFee", centavos: Math.round(Number(fee) * 100) }, () => setFee(""))}>
            Set fee
          </Button>
        </div>
      ) : null}
      {canManage ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block min-w-60 flex-1 space-y-1.5 text-sm font-medium">
            Internal note on the website order
            <input className={field} value={adminNotes} onChange={(e) => setAdminNotes(e.target.value)} />
          </label>
          <Button variant="outline" disabled={pending || !adminNotes.trim()} onClick={() => go({ kind: "note", adminNotes }, () => setAdminNotes(""))}>
            Save note
          </Button>
        </div>
      ) : null}
    </div>
  );
}
