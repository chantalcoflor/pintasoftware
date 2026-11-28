import { describe, expect, it } from "vitest";

import { escapeText, foldLine, formatUtc, serializeCalendar } from "./ical";

describe("ical", () => {
  it("escapes text", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\;c\\\\d\\ne");
  });
  it("formats UTC", () => {
    expect(formatUtc(new Date("2026-06-15T00:30:05.123Z"))).toBe("20260615T003005Z");
  });
  it("folds long lines at 75 octets", () => {
    const folded = foldLine(`SUMMARY:${"x".repeat(200)}`);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(2);
    expect(parts[0]).toHaveLength(75);
    for (const p of parts.slice(1)) {
      expect(p.startsWith(" ")).toBe(true);
      expect(p.length).toBeLessThanOrEqual(75);
    }
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(`SUMMARY:${"x".repeat(200)}`);
  });
  it("does not split multi-byte characters", () => {
    const folded = foldLine(`SUMMARY:${"ñ".repeat(60)}`);
    expect(folded).not.toContain("\uFFFD");
    for (const p of folded.split("\r\n"))
      expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
  });
  it("serializes timed, all-day and recurring events with CRLF", () => {
    const ics = serializeCalendar(
      [
        {
          uid: "a@pinta",
          title: "Safety, toolbox meeting",
          start: new Date("2026-06-15T00:00:00Z"),
          end: new Date("2026-06-15T01:00:00Z"),
          allDay: false,
          rrule: "FREQ=WEEKLY;INTERVAL=1",
          location: "Plant",
        },
        // Independence Day all-day: Manila midnight Jun 12 = 2026-06-11T16:00Z
        {
          uid: "h@pinta",
          title: "Independence Day",
          start: new Date("2026-06-11T16:00:00Z"),
          end: new Date("2026-06-12T16:00:00Z"),
          allDay: true,
        },
      ],
      "Pinta",
      new Date("2026-06-01T00:00:00Z"),
    );
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("SUMMARY:Safety\\, toolbox meeting");
    expect(ics).toContain("DTSTART:20260615T000000Z");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;INTERVAL=1");
    expect(ics).toContain("DTSTART;VALUE=DATE:20260612");
    expect(ics).toContain("DTEND;VALUE=DATE:20260613");
    expect(ics.split("\r\n").filter((l) => l === "BEGIN:VEVENT")).toHaveLength(2);
  });
});
