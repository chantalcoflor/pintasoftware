import { describe, expect, it } from "vitest";

import { ROLE_PERMISSIONS } from "@/config/permissions";
import type { RoleKey } from "@/config/roles";

import { canCreateEvent, canEditEvent, canSeeEvent, type CalendarActor } from "./permissions";

const actor = (
  role: RoleKey,
  id = `u-${role}`,
  departmentId: string | null = "d-ops",
): CalendarActor => ({
  id,
  roleKey: role,
  departmentId,
  permissions: new Set(ROLE_PERMISSIONS[role]),
});

const ADMIN = actor("ADMIN");
const ENG = actor("ENGINEERING");
const IT = actor("IT_ADMIN", "u-it", "d-it");
const APP = actor("APPLICATOR");

type Scenario = [
  string,
  { createdById: string | null; departmentCodes: string[]; readOnly?: boolean },
];
const SCENARIOS: Scenario[] = [
  ["company-wide, by someone else", { createdById: "other", departmentCodes: [] }],
  [
    "engineering + production",
    { createdById: "other", departmentCodes: ["ENGINEERING", "PRODUCTION"] },
  ],
  ["warehouse only", { createdById: "other", departmentCodes: ["WAREHOUSE"] }],
  ["IT only", { createdById: "other", departmentCodes: ["IT"] }],
  ["admin dept", { createdById: "other", departmentCodes: ["ADMIN"] }],
  [
    "engineering + admin (mixed)",
    { createdById: "other", departmentCodes: ["ENGINEERING", "ADMIN"] },
  ],
  ["auto event (holiday)", { createdById: null, departmentCodes: [], readOnly: true }],
];

const EXPECTED: Record<string, Record<string, boolean>> = {
  ADMIN: {
    "company-wide, by someone else": true,
    "engineering + production": true,
    "warehouse only": true,
    "IT only": true,
    "admin dept": true,
    "engineering + admin (mixed)": true,
    "auto event (holiday)": false,
  },
  ENGINEERING: {
    "company-wide, by someone else": false,
    "engineering + production": true,
    "warehouse only": true,
    "IT only": false,
    "admin dept": false,
    "engineering + admin (mixed)": false,
    "auto event (holiday)": false,
  },
  IT_ADMIN: {
    "company-wide, by someone else": false,
    "engineering + production": false,
    "warehouse only": false,
    "IT only": true,
    "admin dept": false,
    "engineering + admin (mixed)": false,
    "auto event (holiday)": false,
  },
  APPLICATOR: {
    "company-wide, by someone else": false,
    "engineering + production": false,
    "warehouse only": false,
    "IT only": false,
    "admin dept": false,
    "engineering + admin (mixed)": false,
    "auto event (holiday)": false,
  },
};

describe("canEditEvent (role × scenario)", () => {
  const users = { ADMIN, ENGINEERING: ENG, IT_ADMIN: IT, APPLICATOR: APP };
  const cases = Object.entries(users).flatMap(([role, u]) =>
    SCENARIOS.map(([name, ev]) => [role, name, u, ev] as const),
  );
  it.each(cases)("%s / %s", (role, name, u, ev) => {
    expect(canEditEvent(u, ev)).toBe(EXPECTED[role]![name]);
  });

  it("editors can always edit their own events", () => {
    expect(canEditEvent(ENG, { createdById: ENG.id, departmentCodes: ["ADMIN"] })).toBe(true);
    expect(canEditEvent(IT, { createdById: IT.id, departmentCodes: [] })).toBe(true);
  });
  it("applicators can't edit even their own (read-only role)", () => {
    expect(canEditEvent(APP, { createdById: APP.id, departmentCodes: [] })).toBe(false);
  });
  it("own auto events are still read-only", () => {
    expect(
      canEditEvent(ADMIN, { createdById: ADMIN.id, departmentCodes: [], readOnly: true }),
    ).toBe(false);
  });
});

describe("canCreateEvent", () => {
  it("only editAll may create company-wide events", () => {
    expect(canCreateEvent(ADMIN, [])).toBe(true);
    expect(canCreateEvent(ENG, [])).toBe(false);
    expect(canCreateEvent(IT, [])).toBe(false);
  });
  it("scopes department creators", () => {
    expect(canCreateEvent(ENG, ["FIELD", "MAINTENANCE"])).toBe(true);
    expect(canCreateEvent(ENG, ["IT"])).toBe(false);
    expect(canCreateEvent(IT, ["IT"])).toBe(true);
    expect(canCreateEvent(APP, ["OPERATIONS"])).toBe(false);
  });
});

describe("canSeeEvent", () => {
  const base = { roleKeys: [], departmentIds: [], createdById: "x", attendeeIds: [] };
  it("ALL is visible to everyone", () => {
    expect(canSeeEvent(APP, { ...base, visibility: "ALL" })).toBe(true);
  });
  it("ROLES / DEPARTMENTS filter", () => {
    expect(canSeeEvent(APP, { ...base, visibility: "ROLES", roleKeys: ["ENGINEERING"] })).toBe(
      false,
    );
    expect(canSeeEvent(ENG, { ...base, visibility: "ROLES", roleKeys: ["ENGINEERING"] })).toBe(
      true,
    );
    expect(canSeeEvent(IT, { ...base, visibility: "DEPARTMENTS", departmentIds: ["d-ops"] })).toBe(
      false,
    );
    expect(canSeeEvent(APP, { ...base, visibility: "DEPARTMENTS", departmentIds: ["d-ops"] })).toBe(
      true,
    );
  });
  it("PRIVATE: creator and attendees only (admin sees all)", () => {
    const ev = { ...base, visibility: "PRIVATE" as const, attendeeIds: [APP.id] };
    expect(canSeeEvent(APP, ev)).toBe(true);
    expect(canSeeEvent(ENG, ev)).toBe(false);
    expect(canSeeEvent(ADMIN, ev)).toBe(true);
  });
});
