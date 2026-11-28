import { describe, expect, it } from "vitest";

import { announcementInput } from "./schemas";

const base = { title: "Safety day", body: "Hello", audience: "ALL" };

describe("announcement input", () => {
  it("treats datetime-local values as Manila time", () => {
    const v = announcementInput.parse({ ...base, publishAt: "2026-12-01T08:00" });
    expect(v.publishAt?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
  it("rejects expiry before publish", () => {
    expect(() =>
      announcementInput.parse({
        ...base,
        publishAt: "2026-12-02T08:00",
        expiresAt: "2026-12-01T08:00",
      }),
    ).toThrow();
  });
  it("rejects unsafe website links", () => {
    expect(() =>
      announcementInput.parse({ ...base, websiteHref: "javascript:alert(1)" }),
    ).toThrow();
    expect(announcementInput.parse({ ...base, websiteHref: "/shop" }).websiteHref).toBe("/shop");
  });
});
