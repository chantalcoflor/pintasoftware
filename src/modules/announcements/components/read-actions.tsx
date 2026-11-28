"use client";

import { Check, CheckCheck } from "lucide-react";
import { useEffect, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { acknowledgeAnnouncement, markAnnouncementRead } from "../actions";

export function ReadActions({
  id,
  read,
  requiresAck,
  acknowledged,
}: {
  id: string;
  read: boolean;
  requiresAck: boolean;
  acknowledged: boolean;
}) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      {requiresAck && !acknowledged ? (
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              await acknowledgeAnnouncement(id);
              toast.success("Acknowledged");
            })
          }
        >
          <CheckCheck data-icon="inline-start" /> Acknowledge
        </Button>
      ) : null}
      {requiresAck && acknowledged ? (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
          <CheckCheck className="size-3.5" /> Acknowledged
        </span>
      ) : null}
      {!read && !(requiresAck && !acknowledged) ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => start(() => markAnnouncementRead(id))}
        >
          <Check data-icon="inline-start" /> Mark as read
        </Button>
      ) : null}
    </div>
  );
}

/** Marks an announcement read when its detail page opens. */
export function MarkReadOnView({ id, read }: { id: string; read: boolean }) {
  useEffect(() => {
    if (!read) void markAnnouncementRead(id);
  }, [id, read]);
  return null;
}
