import { ComingSoon } from "@/components/common/coming-soon";
import { AREA_PERMISSIONS } from "@/config/nav";
import { requireUser } from "@/lib/auth/permissions";

export default async function ReportsPlaceholder({
  params,
}: {
  params: Promise<{ rest?: string[] }>;
}) {
  const { user } = await requireUser({
    permission: [...AREA_PERMISSIONS.reports],
    path: "/reports",
  });
  const { rest } = await params;
  return (
    <ComingSoon path={`/reports${rest?.length ? `/${rest.join("/")}` : ""}`} home={user.homePath} />
  );
}
