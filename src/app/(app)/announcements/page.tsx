import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import { AnnouncementCard } from "@/modules/announcements/components/announcement-card";
import { maybePublishDue } from "@/modules/announcements/publish";
import {
  canPost,
  listAnnouncements,
  type AnnouncementFilter,
} from "@/modules/announcements/queries";

export const metadata: Metadata = { title: "Announcements" };

const FILTERS: Array<{ key: AnnouncementFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "ack", label: "Needs acknowledgement" },
];

export default async function AnnouncementsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const { user } = await requireUser({ path: "/announcements" });
  const { filter: raw } = await searchParams;
  const filter: AnnouncementFilter = raw === "unread" || raw === "ack" ? raw : "all";
  await maybePublishDue();
  const items = await listAnnouncements(user, { filter, limit: 100, includeScheduledOwn: true });
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Announcements</h1>
          <p className="text-muted-foreground">Company news, HR notices and safety reminders.</p>
        </div>
        {canPost(user) ? (
          <Button render={<Link href="/announcements/new" />}>
            <Plus data-icon="inline-start" /> New announcement
          </Button>
        ) : null}
      </div>
      <nav aria-label="Filter announcements" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={f.key === "all" ? "/announcements" : `/announcements?filter=${f.key}`}
            aria-current={filter === f.key ? "page" : undefined}
            className={cn(
              "inline-flex min-h-9 items-center rounded-full border px-3.5 text-sm font-medium pointer-coarse:min-h-11",
              filter === f.key
                ? "border-secondary bg-secondary text-secondary-foreground"
                : "bg-card hover:bg-muted",
            )}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      <div className="space-y-3">
        {items.length ? (
          items.map((a) => <AnnouncementCard key={a.id} a={a} compact />)
        ) : (
          <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
            {filter === "all" ? "No announcements yet." : "Nothing here. You're all caught up."}
          </div>
        )}
      </div>
    </div>
  );
}
