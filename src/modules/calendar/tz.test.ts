import { describe, expect, it } from "vitest";

import { fromFcDate, toWall, toWallDate, wallToIso } from "./tz";

describe("FullCalendar UTC trick", () => {
  it("converts instants to Manila wall time", () => {
    expect(toWall("2026-06-14T23:00:00.000Z")).toBe("2026-06-15T07:00:00");
    expect(toWallDate("2026-06-11T16:00:00.000Z")).toBe("2026-06-12");
  });
  it("round-trips through FullCalendar dates", () => {
    const fc = new Date(`${toWall("2026-06-14T23:00:00.000Z")}Z`);
    expect(fromFcDate(fc)).toBe("2026-06-14T23:00:00.000Z");
  });
  it("parses form wall times", () => {
    expect(wallToIso("2026-06-15T07:00")).toBe("2026-06-14T23:00:00.000Z");
    expect(wallToIso("2026-06-12")).toBe("2026-06-11T16:00:00.000Z");
  });
});
