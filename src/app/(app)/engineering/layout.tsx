import { AREA_PERMISSIONS } from "@/config/nav";
import { requireUser } from "@/lib/auth/permissions";

/** Area guard: only roles with one of the area's permissions get past this layout. */
export default async function AreaLayout({ children }: { children: React.ReactNode }) {
  await requireUser({ permission: [...AREA_PERMISSIONS.engineering], path: "/engineering" });
  return children;
}
