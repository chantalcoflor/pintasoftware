import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { can, requireUser } from "@/lib/auth/permissions";
import { formatManila } from "@/lib/dates";
import { isWebsiteApiConfigured } from "@/lib/env";
import { allowedAudienceKinds, type AudienceKind } from "@/modules/announcements/audience";
import { AnnouncementComposer } from "@/modules/announcements/components/announcement-composer";
import {
  canEdit,
  composerOptions,
  getAnnouncement,
  posterCapabilities,
} from "@/modules/announcements/queries";

export const metadata: Metadata = { title: "Edit announcement" };

const local = (d: Date | null) => (d ? formatManila(d, "yyyy-MM-dd'T'HH:mm") : "");

export default async function EditAnnouncementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user } = await requireUser({ path: `/announcements/${id}/edit` });
  const a = await getAnnouncement(id, user);
  if (!a) notFound();
  if (!canEdit(user, a)) redirect(`/announcements/${id}?denied=1`);
  const kinds = allowedAudienceKinds(posterCapabilities(user));
  const { departments, roles } = await composerOptions();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link
          href={`/announcements/${id}`}
          className="text-sm text-muted-foreground hover:underline"
        >
          ← Back
        </Link>
        <h1 className="mt-1 text-3xl font-bold">Edit announcement</h1>
      </div>
      <div className="rounded-xl border bg-card p-4 sm:p-6">
        <AnnouncementComposer
          redirectOnSave
          allowedAudiences={kinds}
          departments={departments}
          roles={roles}
          ownDepartmentId={user.departmentId}
          canPublishToWebsite={can(user, "announcements.postAll") && isWebsiteApiConfigured()}
          initial={{
            id: a.id,
            title: a.title,
            body: a.body,
            audience: a.audience as AudienceKind,
            roleKeys: a.roleKeys,
            departmentIds: a.departmentIds,
            priority: a.priority,
            pinned: a.pinned,
            requiresAcknowledgement: a.requiresAcknowledgement,
            publishAt: local(a.publishAt),
            expiresAt: local(a.expiresAt),
          }}
        />
      </div>
    </div>
  );
}
