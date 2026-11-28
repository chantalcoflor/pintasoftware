import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { can, requireUser } from "@/lib/auth/permissions";
import { isWebsiteApiConfigured } from "@/lib/env";
import { allowedAudienceKinds } from "@/modules/announcements/audience";
import { AnnouncementComposer } from "@/modules/announcements/components/announcement-composer";
import { composerOptions, posterCapabilities } from "@/modules/announcements/queries";

export const metadata: Metadata = { title: "New announcement" };

export default async function NewAnnouncementPage() {
  const { user } = await requireUser({ path: "/announcements/new" });
  const kinds = allowedAudienceKinds(posterCapabilities(user));
  if (!kinds.length) redirect("/announcements?denied=1");
  const { departments, roles } = await composerOptions();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/announcements" className="text-sm text-muted-foreground hover:underline">
          ← Announcements
        </Link>
        <h1 className="mt-1 text-3xl font-bold">New announcement</h1>
      </div>
      <div className="rounded-xl border bg-card p-4 sm:p-6">
        <AnnouncementComposer
          redirectOnSave
          allowedAudiences={kinds}
          departments={departments}
          roles={roles}
          ownDepartmentId={user.departmentId}
          canPublishToWebsite={can(user, "announcements.postAll") && isWebsiteApiConfigured()}
        />
      </div>
    </div>
  );
}
