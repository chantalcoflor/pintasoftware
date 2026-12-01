import { describe, expect, it } from "vitest";

import { csvCell, maskSnapshot } from "./audit-format";

describe("maskSnapshot", () => {
  const snap = { name: "Juan Dela Cruz", rateCentavos: 69500, payBasis: "DAILY", nested: { netCentavos: 1234500, note: "ok" }, roleKey: "ADMIN" };

  it("hides pay figures from viewers without salary access", () => {
    const out = maskSnapshot(snap, false);
    expect(out).not.toContain("69500");
    expect(out).not.toContain("1234500");
    expect(out).not.toContain("DAILY");
    expect(out).toContain('"rateCentavos":"•••"');
    expect(out).toContain("Juan Dela Cruz");
    expect(out).toContain('"roleKey":"ADMIN"');
  });

  it("shows everything to viewers with salary access", () => {
    expect(maskSnapshot(snap, true)).toContain("69500");
  });

  it("handles empty and long snapshots", () => {
    expect(maskSnapshot(null, false)).toBe("");
    expect(maskSnapshot({ text: "x".repeat(2000) }, true)).toMatch(/…$/);
  });
});

describe("csvCell", () => {
  it("neutralises spreadsheet formulas and quotes separators", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("plain")).toBe("plain");
  });
});
