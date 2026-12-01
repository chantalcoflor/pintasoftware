import { describe, expect, it } from "vitest";

import { allMatch, delayLabel, fill, matches } from "./catalog";

const p = { status: "SENT", total: 125_000, customerReplied: false, customer: { name: "Ana Cruz", hasEmail: true } };

describe("automation conditions", () => {
  it("compares text case-insensitively, numbers numerically and yes/no flags", () => {
    expect(matches({ field: "status", op: "eq", value: "sent" }, p)).toBe(true);
    expect(matches({ field: "status", op: "neq", value: "SENT" }, p)).toBe(false);
    expect(matches({ field: "total", op: "gt", value: "100000" }, p)).toBe(true);
    expect(matches({ field: "total", op: "lt", value: "100000" }, p)).toBe(false);
    expect(matches({ field: "customerReplied", op: "is", value: "false" }, p)).toBe(true);
    expect(matches({ field: "customer.hasEmail", op: "is", value: "yes" }, p)).toBe(true);
    expect(matches({ field: "customer.name", op: "contains", value: "cruz" }, p)).toBe(true);
  });

  it("needs every condition; none means always", () => {
    expect(allMatch([], p)).toBe(true);
    expect(allMatch([{ field: "status", op: "eq", value: "SENT" }, { field: "customerReplied", op: "is", value: "true" }], p)).toBe(false);
  });

  it("fills message templates", () => {
    expect(fill("Hi {{customer.name}}, about {{ number }}{{missing}}.", { ...p, number: "QTN-2026-0001" })).toBe("Hi Ana Cruz, about QTN-2026-0001.");
  });

  it("describes delays", () => {
    expect(delayLabel(0)).toBe("right away");
    expect(delayLabel(4320)).toBe("after 3 days");
    expect(delayLabel(1440)).toBe("after 1 day");
  });
});
