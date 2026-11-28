import { RoleHome } from "@/components/common/role-home";
import { requireUser } from "@/lib/auth/permissions";

export default async function AdminHome() {
  const { user } = await requireUser({ path: "/admin" });
  return (
    <RoleHome
      user={user}
      title="HR, payroll and accounting"
      items={[
        "Employees and 201 files",
        "Leave approvals",
        "Attendance",
        "Payroll runs",
        "Accounting",
        "Announcements",
      ]}
    />
  );
}
