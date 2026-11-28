import { NAV, type NavGroup } from "@/config/nav";

/** Navigation groups visible to a permission set (empty groups removed). */
export function navFor(permissions: ReadonlySet<string>, roleKey: string): NavGroup[] {
  return NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => {
      if (i.permission && !permissions.has(i.permission)) return false;
      // Home links point at the role home; skip the generic one for clarity.
      if (i.href === "/home" && roleKey) return true;
      return true;
    }),
  })).filter((g) => g.items.length > 0);
}
