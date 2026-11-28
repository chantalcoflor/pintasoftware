import { Megaphone } from "lucide-react";
import Link from "next/link";

import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SessionUser } from "@/lib/auth/session";

import { maybePublishDue } from "../publish";
import { listAnnouncements } from "../queries";

import { AnnouncementCard } from "./announcement-card";

/** Dashboard widget: pinned first, then newest. */
export async function AnnouncementFeed({ user, limit = 5 }: { user: SessionUser; limit?: number }) {
  await maybePublishDue();
  const items = await listAnnouncements(user, { limit });
  const unread = items.filter((a) => a.reads.length === 0).length;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Megaphone className="size-4" /> Announcements
          {unread ? (
            <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
              {unread} new
            </span>
          ) : null}
        </CardTitle>
        <CardAction>
          <Link
            href="/announcements"
            className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
          >
            All announcements
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.length ? (
          items.map((a) => <AnnouncementCard key={a.id} a={a} compact />)
        ) : (
          <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No announcements right now. Company news, safety reminders and HR notices will show up
            here.
          </div>
        )}
      </CardContent>
    </Card>
  );
}
