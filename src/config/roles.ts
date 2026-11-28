/**
 * Role metadata (labels, home pages, colors). Permissions themselves are DATA
 * (Permission + RolePermission tables) so new roles need no auth-layer code.
 */
export const ROLE_KEYS = ["ADMIN", "ENGINEERING", "IT_ADMIN", "APPLICATOR"] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export interface RoleMeta {
  key: RoleKey;
  label: string;
  description: string;
  home: string;
  /** Tailwind classes for the role chip */
  chip: string;
}

export const ROLES: Record<RoleKey, RoleMeta> = {
  ADMIN: {
    key: "ADMIN",
    label: "Admin",
    description: "HR, payroll and accounting",
    home: "/admin",
    chip: "bg-orange-100 text-orange-700 dark:bg-orange-700/30 dark:text-orange-300",
  },
  ENGINEERING: {
    key: "ENGINEERING",
    label: "Engineering",
    description: "Engineering, production and inventory",
    home: "/engineering",
    chip: "bg-teal-50 text-teal-700 dark:bg-teal-700/30 dark:text-teal-300",
  },
  IT_ADMIN: {
    key: "IT_ADMIN",
    label: "IT admin",
    description: "Users, integrations and system settings",
    home: "/it",
    chip: "bg-ink-100 text-ink-800 dark:bg-ink-800 dark:text-ink-100",
  },
  APPLICATOR: {
    key: "APPLICATOR",
    label: "Employee",
    description: "Self-service: attendance, leave, payslips, jobs",
    home: "/me",
    chip: "bg-sand-100 text-ink-800 dark:bg-ink-800 dark:text-sand-100",
  },
};

export function isRoleKey(value: string): value is RoleKey {
  return (ROLE_KEYS as readonly string[]).includes(value);
}

export function roleHome(role: string): string {
  return isRoleKey(role) ? ROLES[role].home : "/me";
}
