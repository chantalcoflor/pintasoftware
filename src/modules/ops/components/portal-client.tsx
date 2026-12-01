"use client";

import { Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { createPortalLinkAction, portalSignOffAction, revokePortalLinkAction } from "../portal-actions";

export function PortalSignOff({ token }: { token: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await portalSignOffAction(token, name, agree);
          setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "") : (r.error ?? "") });
          if (r.ok) router.refresh();
        });
      }}
    >
      <label className="block space-y-1.5 text-sm font-medium">
        Your full name
        <input className="h-11 w-full rounded-lg border border-input bg-transparent px-3 text-base" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 size-4" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        I confirm the work is finished to my satisfaction.
      </label>
      {msg ? (
        <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-success" : "text-sm text-danger"}>
          {msg.text}
        </p>
      ) : null}
      <Button type="submit" className="min-h-11" disabled={pending}>
        Sign off
      </Button>
    </form>
  );
}

/** Engineering: create, copy or revoke the customer's link for a job. */
export function PortalLink({ jobId, active }: { jobId: string; active: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [url, setUrl] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      {url ? (
        <div role="status" className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-2 text-sm">
          <p className="font-medium">Shown once. Send it to the customer (SMS, WhatsApp or e-mail).</p>
          <code aria-label="Customer link" className="block break-all">
            {url}
          </code>
          <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(url).then(() => toast.success("Copied"))}>
            <Copy data-icon="inline-start" /> Copy
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            (!active || confirm("Make a new link? The old one stops working.")) &&
            start(async () => {
              const r = await createPortalLinkAction(jobId);
              if (r.ok && r.url) setUrl(r.url);
              router.refresh();
            })
          }
        >
          {active ? "New customer link" : "Create customer link"}
        </Button>
        {active ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await revokePortalLinkAction(jobId);
                toast.success(r.message);
                setUrl(null);
                router.refresh();
              })
            }
          >
            Turn off link
          </Button>
        ) : null}
      </div>
    </div>
  );
}
