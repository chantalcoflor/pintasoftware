import { describe, expect, it } from "vitest";

import {
  allowedAudienceKinds,
  checkAudienceAllowed,
  isVisibleTo,
  resolveAudience,
  type AudienceUser,
} from "./audience";

const users: AudienceUser[] = [
  { id: "admin", roleKey: "ADMIN", departmentId: "d-admin" },
  { id: "eng", roleKey: "ENGINEERING", departmentId: "d-ops" },
  { id: "it", roleKey: "IT_ADMIN", departmentId: "d-it" },
  { id: "app1", roleKey: "APPLICATOR", departmentId: "d-ops" },
  { id: "app2", roleKey: "APPLICATOR", departmentId: null },
];

describe("resolveAudience", () => {
  it("ALL targets everyone", () => {
    expect(
      resolveAudience({ audience: "ALL", roleKeys: [], departmentIds: [] }, users),
    ).toHaveLength(5);
  });
  it("ROLES targets matching roles only", () => {
    expect(
      resolveAudience(
        { audience: "ROLES", roleKeys: ["APPLICATOR", "IT_ADMIN"], departmentIds: [] },
        users,
      ).sort(),
    ).toEqual(["app1", "app2", "it"]);
  });
  it("DEPARTMENTS targets matching departments and skips users without one", () => {
    expect(
      resolveAudience(
        { audience: "DEPARTMENTS", roleKeys: [], departmentIds: ["d-ops"] },
        users,
      ).sort(),
    ).toEqual(["app1", "eng"]);
  });
  it("PRIVATE targets nobody", () => {
    expect(
      resolveAudience({ audience: "PRIVATE", roleKeys: [], departmentIds: [] }, users),
    ).toEqual([]);
  });
  it("empty role list targets nobody", () => {
    expect(resolveAudience({ audience: "ROLES", roleKeys: [], departmentIds: [] }, users)).toEqual(
      [],
    );
  });
  it("does not count the author unless matched", () => {
    const ids = resolveAudience(
      { audience: "DEPARTMENTS", roleKeys: [], departmentIds: ["d-ops"], createdById: "admin" },
      users,
    );
    expect(ids).not.toContain("admin");
  });
  it("deduplicates", () => {
    expect(
      resolveAudience({ audience: "ALL", roleKeys: [], departmentIds: [] }, [...users, users[0]!]),
    ).toHaveLength(5);
  });
});

describe("isVisibleTo", () => {
  it("authors always see their own", () => {
    expect(
      isVisibleTo(
        { audience: "PRIVATE", roleKeys: [], departmentIds: [], createdById: "eng" },
        users[1]!,
      ),
    ).toBe(true);
  });
  it("respects roles and departments", () => {
    const a = { audience: "ROLES" as const, roleKeys: ["ADMIN"], departmentIds: [] };
    expect(isVisibleTo(a, users[0]!)).toBe(true);
    expect(isVisibleTo(a, users[3]!)).toBe(false);
    const d = { audience: "DEPARTMENTS" as const, roleKeys: [], departmentIds: ["d-ops"] };
    expect(isVisibleTo(d, users[4]!)).toBe(false);
  });
});

describe("posting rules", () => {
  const admin = { postAll: true, postDepartment: true, postSystem: true, departmentId: "d-admin" };
  const eng = { postAll: false, postDepartment: true, postSystem: false, departmentId: "d-ops" };
  const it_ = { postAll: false, postDepartment: false, postSystem: true, departmentId: "d-it" };
  const app = { postAll: false, postDepartment: false, postSystem: false, departmentId: "d-ops" };

  it("admin can target anything", () => {
    expect(
      checkAudienceAllowed(
        { audience: "ROLES", roleKeys: ["APPLICATOR"], departmentIds: [] },
        admin,
      ),
    ).toBeNull();
    expect(
      checkAudienceAllowed(
        { audience: "DEPARTMENTS", roleKeys: [], departmentIds: ["x", "y"] },
        admin,
      ),
    ).toBeNull();
    expect(
      checkAudienceAllowed({ audience: "ROLES", roleKeys: [], departmentIds: [] }, admin),
    ).toMatch(/role/);
  });
  it("engineering only posts to its own department", () => {
    expect(
      checkAudienceAllowed(
        { audience: "DEPARTMENTS", roleKeys: [], departmentIds: ["d-ops"] },
        eng,
      ),
    ).toBeNull();
    expect(
      checkAudienceAllowed(
        { audience: "DEPARTMENTS", roleKeys: [], departmentIds: ["d-admin"] },
        eng,
      ),
    ).not.toBeNull();
    expect(
      checkAudienceAllowed({ audience: "ALL", roleKeys: [], departmentIds: [] }, eng),
    ).not.toBeNull();
    expect(
      checkAudienceAllowed(
        { audience: "DEPARTMENTS", roleKeys: [], departmentIds: ["d-ops", "d-it"] },
        eng,
      ),
    ).not.toBeNull();
  });
  it("IT posts system notices to everyone only", () => {
    expect(
      checkAudienceAllowed({ audience: "ALL", roleKeys: [], departmentIds: [] }, it_),
    ).toBeNull();
    expect(
      checkAudienceAllowed({ audience: "ROLES", roleKeys: ["ADMIN"], departmentIds: [] }, it_),
    ).not.toBeNull();
  });
  it("applicators cannot post", () => {
    expect(
      checkAudienceAllowed({ audience: "ALL", roleKeys: [], departmentIds: [] }, app),
    ).not.toBeNull();
    expect(allowedAudienceKinds(app)).toEqual([]);
  });
  it("lists allowed kinds", () => {
    expect(allowedAudienceKinds(admin)).toEqual(["ALL", "ROLES", "DEPARTMENTS"]);
    expect(allowedAudienceKinds(eng)).toEqual(["DEPARTMENTS"]);
    expect(allowedAudienceKinds(it_)).toEqual(["ALL"]);
  });
});
