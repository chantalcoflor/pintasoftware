import type { PermissionKey } from "./permissions";

/**
 * Sidebar navigation. Each item names the permission needed to see it; the shell
 * filters by the signed-in user's permissions (Stage 4). Icons are lucide names.
 */
export interface NavItem {
  title: string;
  href: string;
  icon: string;
  /** Permission key; omitted = every signed-in user */
  permission?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    label: "General",
    items: [
      { title: "Home", href: "/home", icon: "House" },
      { title: "Calendar", href: "/calendar", icon: "CalendarDays" },
      { title: "Announcements", href: "/announcements", icon: "Megaphone" },
      { title: "Notifications", href: "/notifications", icon: "Bell" },
    ],
  },
  {
    label: "Me",
    items: [
      {
        title: "My attendance",
        href: "/me/attendance",
        icon: "Clock",
        permission: "me.attendance",
      },
      { title: "My leave", href: "/me/leave", icon: "Plane", permission: "me.leave" },
      {
        title: "My payslips",
        href: "/me/payslips",
        icon: "ReceiptText",
        permission: "me.payslips",
      },
      { title: "My jobs", href: "/me/jobs", icon: "HardHat", permission: "me.jobs" },
      { title: "My profile", href: "/me/profile", icon: "UserRound" },
    ],
  },
  {
    label: "HR and payroll",
    items: [
      { title: "Admin home", href: "/admin", icon: "LayoutDashboard", permission: "hr.view" },
      { title: "Employees", href: "/admin/hr/employees", icon: "Users", permission: "hr.view" },
      {
        title: "Attendance",
        href: "/admin/attendance",
        icon: "Fingerprint",
        permission: "attendance.manage",
      },
      { title: "Leave", href: "/admin/leave", icon: "Plane", permission: "leave.approve" },
      { title: "Payroll", href: "/admin/payroll", icon: "Wallet", permission: "payroll.view" },
      {
        title: "Accounting",
        href: "/admin/accounting",
        icon: "Landmark",
        permission: "accounting.view",
      },
    ],
  },
  {
    label: "Engineering",
    items: [
      {
        title: "Engineering home",
        href: "/engineering",
        icon: "LayoutDashboard",
        permission: "crm.view",
      },
      { title: "Inbox", href: "/engineering/inbox", icon: "Inbox", permission: "inbox.view" },
      { title: "Leads", href: "/engineering/leads", icon: "Target", permission: "crm.view" },
      {
        title: "Customers",
        href: "/engineering/customers",
        icon: "Building2",
        permission: "crm.view",
      },
      {
        title: "Quotations",
        href: "/engineering/quotations",
        icon: "FileText",
        permission: "crm.view",
      },
      {
        title: "Inspections",
        href: "/engineering/inspections",
        icon: "ClipboardCheck",
        permission: "ops.view",
      },
      { title: "Job orders", href: "/engineering/jobs", icon: "HardHat", permission: "ops.view" },
      {
        title: "Production",
        href: "/engineering/production",
        icon: "Factory",
        permission: "production.view",
      },
      {
        title: "Inventory",
        href: "/engineering/inventory",
        icon: "Boxes",
        permission: "inventory.view",
      },
      {
        title: "Website orders",
        href: "/engineering/orders",
        icon: "ShoppingCart",
        permission: "crm.view",
      },
    ],
  },
  {
    label: "IT",
    items: [
      { title: "IT home", href: "/it", icon: "LayoutDashboard", permission: "it.users" },
      { title: "Users", href: "/it/users", icon: "UserCog", permission: "it.users" },
      { title: "Roles", href: "/it/roles", icon: "ShieldCheck", permission: "it.roles" },
      {
        title: "Integrations",
        href: "/it/integrations",
        icon: "Plug",
        permission: "it.integrations",
      },
      { title: "Audit log", href: "/it/audit", icon: "ScrollText", permission: "audit.view" },
      { title: "System health", href: "/it/health", icon: "Activity", permission: "it.settings" },
    ],
  },
  {
    label: "Insights",
    items: [
      { title: "Reports", href: "/reports", icon: "ChartColumn", permission: "reports.view" },
    ],
  },
];

/**
 * Who may enter each top-level area (any one permission is enough). Pages inside
 * still check their own, narrower permissions.
 */
export const AREA_PERMISSIONS = {
  admin: ["hr.manage", "payroll.view", "accounting.view", "attendance.manage", "leave.approve"],
  engineering: ["crm.view", "inbox.view", "ops.view", "production.view", "inventory.view"],
  it: ["it.users", "it.roles", "it.integrations", "it.settings"],
  reports: ["reports.view"],
} as const satisfies Record<string, readonly PermissionKey[]>;
