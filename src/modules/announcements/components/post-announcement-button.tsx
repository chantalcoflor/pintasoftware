import { can } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { isWebsiteApiConfigured } from "@/lib/env";

import { allowedAudienceKinds } from "../audience";
import { composerOptions, posterCapabilities } from "../queries";

import { PostAnnouncementDialog } from "./post-announcement-dialog";

/** "Post announcement" button that opens the composer in a dialog (only for posters). */
export async function PostAnnouncementButton({ user }: { user: SessionUser }) {
  const kinds = allowedAudienceKinds(posterCapabilities(user));
  if (!kinds.length) return null;
  const { departments, roles } = await composerOptions();
  return (
    <PostAnnouncementDialog
      allowedAudiences={kinds}
      departments={departments}
      roles={roles}
      ownDepartmentId={user.departmentId}
      canPublishToWebsite={can(user, "announcements.postAll") && isWebsiteApiConfigured()}
    />
  );
}
