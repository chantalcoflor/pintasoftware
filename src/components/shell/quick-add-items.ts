import type { QuickAddItem } from "./quick-add";

/** Quick-add entries filtered by permission. */
export function quickAddFor(permissions: ReadonlySet<string>): QuickAddItem[] {
  const all: Array<QuickAddItem & { perm: string[] }> = [
    { label: "New employee", href: "/admin/hr/employees/new", perm: ["hr.manage"] },
    { label: "New leave request", href: "/me/leave/new", perm: ["me.leave"] },
    {
      label: "New announcement",
      href: "/announcements/new",
      perm: ["announcements.postAll", "announcements.postDepartment", "announcements.postSystem"],
    },
    {
      label: "New event",
      href: "/calendar?new=1",
      perm: ["calendar.editAll", "calendar.editEngineering", "calendar.editIT"],
    },
    { label: "New lead", href: "/engineering/leads/new", perm: ["crm.manage"] },
    { label: "New job order", href: "/engineering/jobs/new", perm: ["ops.manage"] },
  ];
  return all
    .filter((i) => i.perm.some((p) => permissions.has(p)))
    .map(({ label, href }) => ({ label, href }));
}
