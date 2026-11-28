import { Pin } from "lucide-react";
import Link from "next/link";

import { formatManila } from "@/lib/dates";
import { cn } from "@/lib/utils";

import type { AnnouncementRow } from "../queries";

import { Markdown } from "./markdown";
import { PriorityBadge } from "./priority-badge";
import { ReadActions } from "./read-actions";

export function AnnouncementCard({
  a,
  compact = false,
}: {
  a: AnnouncementRow;
  compact?: boolean;
}) {
  const read = a.reads[0];
  const unread = !read;
  const system = a.createdBy?.roleKey === "IT_ADMIN";
  const scheduled = a.publishAt > new Date();
  return (
    <article
      className={cn(
        "relative rounded-xl border p-4",
        a.priority === "URGENT" ? "border-danger/40 bg-danger/5" : "bg-card",
      )}
    >
      {unread ? (
        <span
          aria-label="Unread"
          className="absolute top-4 right-4 size-2.5 rounded-full bg-primary"
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-2 pr-6">
        {a.pinned ? <Pin className="size-3.5 text-muted-foreground" aria-label="Pinned" /> : null}
        <PriorityBadge priority={a.priority} system={system} />
        {scheduled ? <span className="text-xs text-muted-foreground">Scheduled</span> : null}
        <span className="text-xs text-muted-foreground">
          {formatManila(a.publishAt, "MMM d, yyyy · h:mm a")}
          {a.createdBy ? ` · ${a.createdBy.name ?? a.createdBy.username}` : ""}
        </span>
      </div>
      <h3 className={cn("mt-1.5 font-semibold", unread && "text-foreground")}>
        <Link href={`/announcements/${a.id}`} className="hover:underline">
          {a.title}
        </Link>
      </h3>
      <div className={cn("mt-1", compact && "line-clamp-3")}>
        <Markdown>{a.body}</Markdown>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <ReadActions
          id={a.id}
          read={!unread}
          requiresAck={a.requiresAcknowledgement}
          acknowledged={Boolean(read?.acknowledgedAt)}
        />
        {compact ? (
          <Link
            href={`/announcements/${a.id}`}
            className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
          >
            Read more
          </Link>
        ) : null}
      </div>
    </article>
  );
}
