/**
 * Permission catalogue and the default role matrix (docs/pinta/PRODUCT.md §3).
 * This file only SEEDS the Permission / RolePermission tables; at runtime the
 * database is the source of truth, so IT can edit the matrix without code.
 */
import type { RoleKey } from "./roles";

export const PERMISSIONS = {
  // Self-service (every employee)
  "me.attendance": { module: "me", label: "Clock in/out and view own attendance" },
  "me.leave": { module: "me", label: "File and view own leave" },
  "me.payslips": { module: "me", label: "View own payslips" },
  "me.expenses": { module: "me", label: "File own expense claims" },
  "chat.use": { module: "me", label: "Use Messages (chats with colleagues)" },
  "me.jobs": { module: "me", label: "View own assigned job orders" },
  "me.materials": { module: "me", label: "Log materials used on own job" },
  // HR
  "hr.view": { module: "hr", label: "View employee list and profiles" },
  "hr.manage": { module: "hr", label: "Add, edit, regularize and separate employees" },
  "hr.viewSalary": { module: "hr", label: "See salaries and pay rates" },
  "hr.viewSensitive": { module: "hr", label: "Reveal government IDs and bank accounts" },
  "hr.crewList": { module: "hr", label: "View the field crew list" },
  // Timekeeping and leave
  "attendance.manage": { module: "timekeeping", label: "Manage attendance and timesheets" },
  "attendance.viewCrew": { module: "timekeeping", label: "View crew attendance" },
  "leave.approve": { module: "leave", label: "Approve or deny any leave" },
  "leave.approveCrew": { module: "leave", label: "Approve own crew's leave" },
  // Payroll and accounting
  "payroll.view": { module: "payroll", label: "View payroll runs" },
  "payroll.run": { module: "payroll", label: "Compute payroll runs" },
  "payroll.approve": { module: "payroll", label: "Approve, pay and lock payroll runs" },
  "accounting.view": { module: "accounting", label: "View accounting" },
  "accounting.manage": { module: "accounting", label: "Post entries and manage accounting" },
  // Company-wide
  "announcements.postAll": { module: "announcements", label: "Post announcements to anyone" },
  "announcements.postDepartment": { module: "announcements", label: "Post to own department" },
  "announcements.postSystem": { module: "announcements", label: "Post system notices" },
  "calendar.editAll": { module: "calendar", label: "Edit every department's calendar" },
  "calendar.editEngineering": {
    module: "calendar",
    label: "Edit Engineering/Production/Warehouse events",
  },
  "calendar.editIT": { module: "calendar", label: "Edit IT events" },
  // CRM and operations
  "crm.view": { module: "crm", label: "View leads, customers, quotations and orders" },
  "crm.manage": { module: "crm", label: "Manage leads, customers, quotations and orders" },
  "inbox.view": { module: "inbox", label: "View the unified inbox" },
  "inbox.reply": { module: "inbox", label: "Reply and assign conversations" },
  "ops.view": { module: "engineering", label: "View inspections and job orders" },
  "ops.manage": { module: "engineering", label: "Manage inspections and job orders" },
  "production.view": { module: "production", label: "View production" },
  "production.manage": { module: "production", label: "Manage production batches and BOMs" },
  "inventory.view": { module: "inventory", label: "View inventory" },
  "inventory.manage": { module: "inventory", label: "Manage stock and purchase orders" },
  "inventory.approve": { module: "inventory", label: "Approve large stock adjustments and purchase orders" },
  "crm.approveDiscount": { module: "crm", label: "Approve quotation discounts above the limit" },
  // IT
  "it.users": { module: "it", label: "Manage user accounts" },
  "it.roles": { module: "it", label: "Manage roles and permissions" },
  "it.integrations": { module: "it", label: "Manage integrations and API keys" },
  "it.settings": { module: "it", label: "System settings, health and backups" },
  "audit.view": { module: "it", label: "View the audit log" },
  // Reports and Stage 13 extras
  "reports.view": { module: "reports", label: "View cross-module reports" },
  "automations.manage": { module: "automations", label: "Create and edit automation rules" },
  "recruitment.manage": { module: "hr", label: "Manage job openings and applicants" },
  "safety.view": { module: "hr", label: "View training certificates and incident reports" },
  "assistant.use": { module: "assistant", label: "Ask the Pinta assistant (answers only from data you can see)" },
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

const SELF: PermissionKey[] = ["me.attendance", "me.leave", "me.payslips", "me.expenses", "chat.use"];

export const ROLE_PERMISSIONS: Record<RoleKey, PermissionKey[]> = {
  ADMIN: [
    ...SELF,
    "hr.view",
    "hr.manage",
    "hr.viewSalary",
    "hr.viewSensitive",
    "hr.crewList",
    "attendance.manage",
    "attendance.viewCrew",
    "leave.approve",
    "leave.approveCrew",
    "payroll.view",
    "payroll.run",
    "payroll.approve",
    "accounting.view",
    "accounting.manage",
    "announcements.postAll",
    "announcements.postDepartment",
    "announcements.postSystem",
    "calendar.editAll",
    "calendar.editEngineering",
    "calendar.editIT",
    "crm.view",
    "inbox.view",
    "ops.view",
    "production.view",
    "inventory.view",
    "inventory.approve",
    "crm.approveDiscount",
    "audit.view",
    "reports.view",
    "automations.manage",
    "recruitment.manage",
    "safety.view",
    "assistant.use",
  ],
  ENGINEERING: [
    ...SELF,
    "hr.crewList",
    "attendance.viewCrew",
    "leave.approveCrew",
    "announcements.postDepartment",
    "calendar.editEngineering",
    "crm.view",
    "crm.manage",
    "inbox.view",
    "inbox.reply",
    "ops.view",
    "ops.manage",
    "production.view",
    "production.manage",
    "inventory.view",
    "inventory.manage",
    "reports.view",
    "automations.manage",
    "safety.view",
    "assistant.use",
  ],
  IT_ADMIN: [
    ...SELF,
    "hr.view",
    "announcements.postSystem",
    "calendar.editIT",
    "it.users",
    "it.roles",
    "it.integrations",
    "it.settings",
    "audit.view",
    "assistant.use",
  ],
  APPLICATOR: [...SELF, "me.jobs", "me.materials"],
};
