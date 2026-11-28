import { RoleHome } from "@/components/common/role-home";
import { requireUser } from "@/lib/auth/permissions";

export default async function MeHome() {
  const { user } = await requireUser({ path: "/me" });
  return (
    <RoleHome
      user={user}
      title="My Pinta"
      items={["Clock in / out", "Today's job", "Leave", "Payslips", "Announcements", "Calendar"]}
    />
  );
}
