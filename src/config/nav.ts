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
  /** Empty label = the unlabelled top group */
  label: string;
  items: NavItem[];
  /** Roles for which this is a main group (shown open). Others see it collapsed. */
  primaryFor?: string[];
}

export const NAV: NavGroup[] = [
  {
    label: "",
    items: [
      { title: "Home", href: "/home", icon: "House" },
      { title: "Calendar", href: "/calendar", icon: "CalendarDays" },
      { title: "Announcements", href: "/announcements", icon: "Megaphone" },
      { title: "Messages", href: "/chat", icon: "MessageCircle", permission: "chat.use" },
    ],
  },
  {
    label: "My work",
    primaryFor: ["APPLICATOR"],
    items: [
      { title: "Attendance", href: "/me/attendance", icon: "Clock", permission: "me.attendance" },
      { title: "Leave", href: "/me/leave", icon: "Plane", permission: "me.leave" },
      { title: "Payslips", href: "/me/payslips", icon: "ReceiptText", permission: "me.payslips" },
      { title: "Expenses", href: "/me/expenses", icon: "Wallet", permission: "me.expenses" },
      { title: "My jobs", href: "/me/jobs", icon: "HardHat", permission: "me.jobs" },
      { title: "Requests", href: "/me/requests", icon: "FileText" },
      { title: "Report a safety issue", href: "/me/incidents", icon: "ShieldCheck" },
      { title: "My review", href: "/me/review", icon: "Target" },
      { title: "My profile", href: "/me/profile", icon: "UserRound" },
    ],
  },
  {
    label: "HR and payroll",
    primaryFor: ["ADMIN"],
    items: [
      { title: "Employees", href: "/admin/hr/employees", icon: "Users", permission: "hr.view" },
      { title: "Employee requests", href: "/admin/hr/requests", icon: "ClipboardCheck", permission: "hr.manage" },
      { title: "Recruitment", href: "/admin/hr/recruitment", icon: "UserRound", permission: "recruitment.manage" },
      { title: "Performance", href: "/admin/hr/performance", icon: "Target", permission: "hr.manage" },
      { title: "Training", href: "/admin/hr/training", icon: "ShieldCheck", permission: "safety.view" },
      { title: "Safety reports", href: "/admin/hr/safety", icon: "Megaphone", permission: "safety.view" },
      { title: "Assets and PPE", href: "/admin/hr/assets", icon: "Boxes", permission: "hr.manage" },
      { title: "Leave", href: "/admin/leave", icon: "Plane", permission: "leave.approve" },
      {
        title: "Attendance",
        href: "/admin/attendance",
        icon: "Fingerprint",
        permission: "attendance.manage",
      },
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
    label: "Sales and inquiries",
    primaryFor: ["ENGINEERING"],
    items: [
      { title: "Inbox", href: "/engineering/inbox", icon: "Inbox", permission: "inbox.view" },
      { title: "Leads", href: "/engineering/leads", icon: "Target", permission: "crm.view" },
      {
        title: "Quotations",
        href: "/engineering/quotations",
        icon: "FileText",
        permission: "crm.view",
      },
      {
        title: "Customers",
        href: "/engineering/customers",
        icon: "Building2",
        permission: "crm.view",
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
    label: "Operations",
    primaryFor: ["ENGINEERING"],
    items: [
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
      { title: "Field crew", href: "/engineering/crew", icon: "Users", permission: "hr.crewList" },
    ],
  },
  {
    label: "IT",
    primaryFor: ["IT_ADMIN"],
    items: [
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
      { title: "Devices", href: "/it/devices", icon: "Fingerprint", permission: "it.settings" },
      { title: "Data privacy", href: "/it/privacy", icon: "ShieldCheck", permission: "it.settings" },
      { title: "Settings", href: "/it/settings", icon: "Landmark", permission: "it.settings" },
    ],
  },
  {
    label: "My leave and pay",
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
      { title: "My expenses", href: "/me/expenses", icon: "Wallet", permission: "me.expenses" },
    ],
  },
  {
    label: "Insights",
    primaryFor: ["ADMIN", "ENGINEERING"],
    items: [
      { title: "Reports", href: "/reports", icon: "ChartColumn", permission: "reports.view" },
      { title: "Automations", href: "/automations", icon: "Activity", permission: "automations.manage" },
    ],
  },
];

/**
 * Who may enter each top-level area (any one permission is enough). Pages inside
 * still check their own, narrower permissions.
 */
export const AREA_PERMISSIONS = {
  admin: [
    "hr.view",
    "hr.manage",
    "payroll.view",
    "accounting.view",
    "attendance.manage",
    "leave.approve",
  ],
  engineering: ["crm.view", "inbox.view", "ops.view", "production.view", "inventory.view"],
  it: ["it.users", "it.roles", "it.integrations", "it.settings"],
  reports: ["reports.view"],
} as const satisfies Record<string, readonly PermissionKey[]>;
