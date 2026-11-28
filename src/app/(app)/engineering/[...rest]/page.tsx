import { ComingSoon } from "@/components/common/coming-soon";
import { requireUser } from "@/lib/auth/permissions";

export default async function Placeholder({ params }: { params: Promise<{ rest: string[] }> }) {
  const { user } = await requireUser();
  const { rest } = await params;
  return <ComingSoon path={`/engineering/${rest.join("/")}`} home={user.homePath} />;
}
