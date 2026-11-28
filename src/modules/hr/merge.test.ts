import { describe, expect, it } from "vitest";

import { mergeFieldsIn, renderMergeFields } from "./merge";

describe("merge fields", () => {
  it("replaces known fields and keeps unknown ones visible", () => {
    expect(
      renderMergeFields("Hi {{ name }}, {{x.y}} {{missing}}", { name: "Ana", "x.y": "ok" }),
    ).toBe("Hi Ana, ok {{missing}}");
  });
  it("lists fields once", () => expect(mergeFieldsIn("{{a}} {{b.c}} {{a}}")).toEqual(["a", "b.c"]));
});
