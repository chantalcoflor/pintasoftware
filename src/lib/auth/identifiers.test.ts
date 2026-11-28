import { describe, expect, it } from "vitest";

import { classifyIdentifier, normalizeEmployeeNo } from "./identifiers";

describe("login identifiers", () => {
  it("normalizes 7-digit employee numbers", () => {
    expect(normalizeEmployeeNo("2025040")).toBe("202540");
    expect(normalizeEmployeeNo("202540")).toBe("202540");
    expect(normalizeEmployeeNo("2025140")).toBe("2025140"); // not the legacy pattern
  });
  it("classifies", () => {
    expect(classifyIdentifier(" Admin@Pinta.cppmi.local ")).toEqual({
      kind: "email",
      value: "admin@pinta.cppmi.local",
    });
    expect(classifyIdentifier("202437")).toEqual({ kind: "employeeNo", value: "202437" });
    expect(classifyIdentifier("ITAdmin")).toEqual({ kind: "username", value: "itadmin" });
  });
});
