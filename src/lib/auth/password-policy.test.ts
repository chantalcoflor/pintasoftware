import { describe, expect, it } from "vitest";

import { checkPasswordPolicy } from "./password-policy";

describe("password policy", () => {
  it("accepts a strong password", () => {
    expect(checkPasswordPolicy("Kalabaw-Naic-2026").ok).toBe(true);
  });
  it.each([
    ["short", "Ab1!short"],
    ["two classes", "alllowercase1234"],
    ["common", "Password123!"],
  ])("rejects %s", (_, pw) => expect(checkPasswordPolicy(pw).ok).toBe(false));
  it("rejects passwords containing the username or email", () => {
    expect(checkPasswordPolicy("Engineering#2026", { username: "engineering" }).ok).toBe(false);
    expect(checkPasswordPolicy("Xjuan.dela.cruz9", { email: "juan.dela.cruz@x.ph" }).ok).toBe(
      false,
    );
  });
  it("seed passwords satisfy the policy", () => {
    for (const pw of [
      "Pinta-Admin-2026!",
      "Pinta-Eng-2026!",
      "Pinta-IT-2026!",
      "Pinta-App-2026!",
    ]) {
      expect(checkPasswordPolicy(pw).errors).toEqual([]);
    }
  });
});
