import { describe, expect, it } from "vitest";

import { readSheet, validateRows } from "./import";

const lookups = {
  departments: [{ id: "d-ops", name: "Operations", code: "OPERATIONS" }],
  positions: [{ id: "p-app", title: "Applicator", departmentId: "d-ops" }],
  existingNos: new Set(["202540"]),
  existingEmails: new Set(["taken@x.ph"]),
};

const header =
  "Employee no.,Last name,First name,Department,Position,Status,Date hired,Pay basis,Rate (PHP),Field crew,Login email\n";

describe("employee import", () => {
  it("parses CSV with quotes and validates rows", async () => {
    const csv =
      header +
      '2025041,"Santos, Jr.",Mario,Operations,Applicator,Probationary,2026-11-03,Hourly,70,Yes,\n' +
      "202540,Reyes,Ana,Operations,,Regular,2024-01-10,Monthly,20000,No,taken@x.ph\n" +
      ",Cruz,Ben,Accounting,,Regular,2024-01-10,Weekly,1,No,\n";
    const raw = await readSheet(Buffer.from(csv), "x.csv");
    expect(raw).toHaveLength(3);
    expect(raw[0]!.lastName).toBe("Santos, Jr.");
    const rows = validateRows(raw, lookups);
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[0]!.input?.employment.employeeNo).toBe("2025041");
    expect(rows[1]!.errors.join(" ")).toMatch(/already exists/);
    expect(rows[1]!.errors.join(" ")).toMatch(/already used/);
    expect(rows[2]!.errors.join(" ")).toMatch(/Unknown department/);
    expect(rows[2]!.errors.join(" ")).toMatch(/Pay basis/);
  });

  it("flags duplicate numbers within the same file", async () => {
    const csv =
      header +
      "202601,A,B,Operations,,Regular,2026-01-02,Hourly,70,No,\n202601,C,D,Operations,,Regular,2026-01-02,Hourly,70,No,\n";
    const rows = validateRows(await readSheet(Buffer.from(csv), "x.csv"), lookups);
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[1]!.errors.join(" ")).toMatch(/already exists/);
  });

  it("rejects probation over six months", async () => {
    const csv =
      "Last name,First name,Department,Status,Date hired,Probation end,Pay basis,Rate (PHP)\nA,B,Operations,Probationary,2026-01-15,2026-08-01,Hourly,70\n";
    const rows = validateRows(await readSheet(Buffer.from(csv), "x.csv"), lookups);
    expect(rows[0]!.input).toBeNull();
    expect(rows[0]!.errors.join(" ")).toMatch(/six months/);
  });
});
