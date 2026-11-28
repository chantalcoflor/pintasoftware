import { RoleHome } from "@/components/common/role-home";
import { requireUser } from "@/lib/auth/permissions";

export default async function EngineeringHome() {
  const { user } = await requireUser({ path: "/engineering" });
  return (
    <RoleHome
      user={user}
      title="Engineering, production and inventory"
      items={[
        "Unified inbox",
        "Leads and quotations",
        "Site inspections",
        "Job orders",
        "Production batches",
        "Inventory",
      ]}
    />
  );
}
