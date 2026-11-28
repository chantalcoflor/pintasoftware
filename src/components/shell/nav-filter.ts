import { NAV, type NavGroup } from "@/config/nav";

export interface VisibleNavGroup extends NavGroup {
  /** Shown open by default (the user's main areas) */
  primary: boolean;
}

/**
 * Navigation for a user: items they have permission for, empty groups removed.
 * The user's own role groups come first and open; other areas follow, collapsed.
 * Employees (APPLICATOR) don't get the duplicate "My leave and pay" group.
 */
export function navFor(permissions: ReadonlySet<string>, roleKey: string): VisibleNavGroup[] {
  const groups = NAV.filter((g) => !(roleKey === "APPLICATOR" && g.label === "My leave and pay"))
    .filter((g) => !(roleKey !== "APPLICATOR" && g.label === "My work"))
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => !i.permission || permissions.has(i.permission)),
      primary: g.label === "" || Boolean(g.primaryFor?.includes(roleKey)),
    }))
    .filter((g) => g.items.length > 0);
  return [...groups.filter((g) => g.primary), ...groups.filter((g) => !g.primary)];
}
