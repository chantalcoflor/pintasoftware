import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { isWebsiteApiConfigured } from "@/lib/env";

import { allowedAudienceKinds } from "../audience";
import { composerOptions, posterCapabilities } from "../queries";

import { AnnouncementComposer } from "./announcement-composer";

/** Server wrapper: renders the inline composer only for users who can post. */
export async function AnnouncementComposerCard({ user }: { user: SessionUser }) {
  const kinds = allowedAudienceKinds(posterCapabilities(user));
  if (!kinds.length) return null;
  const { departments, roles } = await composerOptions();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Post announcement</CardTitle>
        <CardDescription>
          Everyone in the audience gets a notification. Urgent ones are also emailed.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <AnnouncementComposer
          compact
          allowedAudiences={kinds}
          departments={departments}
          roles={roles}
          ownDepartmentId={user.departmentId}
          canPublishToWebsite={can(user, "announcements.postAll") && isWebsiteApiConfigured()}
        />
      </CardContent>
    </Card>
  );
}
