import { Pencil, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { can, requireUser } from "@/lib/auth/permissions";
import { formatManila } from "@/lib/dates";
import { DeleteAnnouncementButton } from "@/modules/announcements/components/delete-button";
import { Markdown } from "@/modules/announcements/components/markdown";
import { PriorityBadge } from "@/modules/announcements/components/priority-badge";
import { MarkReadOnView, ReadActions } from "@/modules/announcements/components/read-actions";
import { canEdit, getAnnouncement } from "@/modules/announcements/queries";

export const metadata: Metadata = { title: "Announcement" };

export default async function AnnouncementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requireUser({ path: `/announcements/${id}` });
  const a = await getAnnouncement(id, user);
  if (!a) notFound();
  const read = a.reads[0];
  const editable = canEdit(user, a);
  const showReceipts = editable || can(user, "announcements.postAll");
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <MarkReadOnView id={a.id} read={Boolean(read)} />
      <Link href="/announcements" className="text-sm text-muted-foreground hover:underline">
        ← Announcements
      </Link>
      <article className="space-y-4 rounded-xl border bg-card p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <PriorityBadge priority={a.priority} system={a.createdBy?.roleKey === "IT_ADMIN"} />
          <span className="text-sm text-muted-foreground">
            {formatManila(a.publishAt, "EEEE, MMM d, yyyy · h:mm a")}
            {a.createdBy ? ` · ${a.createdBy.name ?? a.createdBy.username}` : ""}
          </span>
        </div>
        <h1 className="text-2xl font-bold sm:text-3xl">{a.title}</h1>
        <Markdown className="text-base">{a.body}</Markdown>
        {a.expiresAt ? (
          <p className="text-xs text-muted-foreground">
            Shown until {formatManila(a.expiresAt, "MMM d, yyyy · h:mm a")}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <ReadActions
            id={a.id}
            read={Boolean(read)}
            requiresAck={a.requiresAcknowledgement}
            acknowledged={Boolean(read?.acknowledgedAt)}
          />
          <div className="flex flex-wrap gap-2">
            {showReceipts ? (
              <Button
                variant="outline"
                size="sm"
                render={<Link href={`/announcements/${a.id}/receipts`} />}
              >
                <Users data-icon="inline-start" /> Read receipts
              </Button>
            ) : null}
            {editable ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  render={<Link href={`/announcements/${a.id}/edit`} />}
                >
                  <Pencil data-icon="inline-start" /> Edit
                </Button>
                <DeleteAnnouncementButton id={a.id} />
              </>
            ) : null}
          </div>
        </div>
      </article>
    </div>
  );
}
