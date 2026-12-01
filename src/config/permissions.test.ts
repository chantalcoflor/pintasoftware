import { describe, expect, it } from "vitest";

import { PERMISSION_KEYS, ROLE_PERMISSIONS, type PermissionKey } from "./permissions";
import { ROLE_KEYS, type RoleKey } from "./roles";

/** Expected matrix from docs/pinta/PRODUCT.md, as allowed (✓/R/Own) per role. */
const EXPECTED: Record<PermissionKey, RoleKey[]> = {
  "me.attendance": ["ADMIN", "ENGINEERING", "IT_ADMIN", "APPLICATOR"],
  "me.leave": ["ADMIN", "ENGINEERING", "IT_ADMIN", "APPLICATOR"],
  "me.payslips": ["ADMIN", "ENGINEERING", "IT_ADMIN", "APPLICATOR"],
  "me.expenses": ["ADMIN", "ENGINEERING", "IT_ADMIN", "APPLICATOR"],
  "chat.use": ["ADMIN", "ENGINEERING", "IT_ADMIN", "APPLICATOR"],
  "me.jobs": ["APPLICATOR"],
  "me.materials": ["APPLICATOR"],
  "hr.view": ["ADMIN", "IT_ADMIN"],
  "hr.manage": ["ADMIN"],
  "hr.viewSalary": ["ADMIN"],
  "hr.viewSensitive": ["ADMIN"],
  "hr.crewList": ["ADMIN", "ENGINEERING"],
  "attendance.manage": ["ADMIN"],
  "attendance.viewCrew": ["ADMIN", "ENGINEERING"],
  "leave.approve": ["ADMIN"],
  "leave.approveCrew": ["ADMIN", "ENGINEERING"],
  "payroll.view": ["ADMIN"],
  "payroll.run": ["ADMIN"],
  "payroll.approve": ["ADMIN"],
  "accounting.view": ["ADMIN"],
  "accounting.manage": ["ADMIN"],
  "announcements.postAll": ["ADMIN"],
  "announcements.postDepartment": ["ADMIN", "ENGINEERING"],
  "announcements.postSystem": ["ADMIN", "IT_ADMIN"],
  "calendar.editAll": ["ADMIN"],
  "calendar.editEngineering": ["ADMIN", "ENGINEERING"],
  "calendar.editIT": ["ADMIN", "IT_ADMIN"],
  "crm.view": ["ADMIN", "ENGINEERING"],
  "crm.manage": ["ENGINEERING"],
  "inbox.view": ["ADMIN", "ENGINEERING"],
  "inbox.reply": ["ENGINEERING"],
  "ops.view": ["ADMIN", "ENGINEERING"],
  "ops.manage": ["ENGINEERING"],
  "production.view": ["ADMIN", "ENGINEERING"],
  "production.manage": ["ENGINEERING"],
  "inventory.view": ["ADMIN", "ENGINEERING"],
  "inventory.manage": ["ENGINEERING"],
  "inventory.approve": ["ADMIN"],
  "crm.approveDiscount": ["ADMIN"],
  "it.users": ["IT_ADMIN"],
  "it.roles": ["IT_ADMIN"],
  "it.integrations": ["IT_ADMIN"],
  "it.settings": ["IT_ADMIN"],
  "audit.view": ["ADMIN", "IT_ADMIN"],
  "reports.view": ["ADMIN", "ENGINEERING"],
  "automations.manage": ["ADMIN", "ENGINEERING"],
  "recruitment.manage": ["ADMIN"],
  "safety.view": ["ADMIN", "ENGINEERING"],
  "assistant.use": ["ADMIN", "ENGINEERING", "IT_ADMIN"],
};

describe("role × permission matrix", () => {
  const cases = ROLE_KEYS.flatMap((role) => PERMISSION_KEYS.map((perm) => [role, perm] as const));
  it.each(cases)("%s / %s", (role, perm) => {
    expect(ROLE_PERMISSIONS[role].includes(perm)).toBe(EXPECTED[perm].includes(role));
  });

  it("IT admin never sees salaries or payroll", () => {
    for (const p of ["hr.viewSalary", "hr.viewSensitive", "payroll.view", "payroll.run"] as const) {
      expect(ROLE_PERMISSIONS.IT_ADMIN).not.toContain(p);
    }
  });

  it("only known permission keys are granted", () => {
    for (const role of ROLE_KEYS)
      for (const p of ROLE_PERMISSIONS[role]) expect(PERMISSION_KEYS).toContain(p);
  });
});
