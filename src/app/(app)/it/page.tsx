import { RoleHome } from "@/components/common/role-home";
import { requireUser } from "@/lib/auth/permissions";

export default async function ItHome() {
  const { user } = await requireUser({ path: "/it" });
  return (
    <RoleHome
      user={user}
      title="IT administration"
      items={[
        "Users and roles",
        "Integrations",
        "System health",
        "Audit log",
        "Backups",
        "Data privacy requests",
      ]}
    />
  );
}
