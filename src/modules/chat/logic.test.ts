import { describe, expect, it } from "vitest";

import { canEdit, dmKey, EDIT_WINDOW_MS, isMuted, isShareType, mentionsEveryone, parseMentions, preview, retentionCutoff, seenBy, SHAREABLE, unreadCount } from "./logic";

const t = (min: number) => new Date(Date.UTC(2026, 11, 1, 8, min));

describe("chat rules", () => {
  it("finds @mentions once each, ignoring e-mail addresses", () => {
    expect(parseMentions("@Juan and @maria.santos, see this. cc @juan (mail ana@cppmi.test)")).toEqual(["juan", "maria.santos"]);
    expect(parseMentions("no mentions")).toEqual([]);
    expect(mentionsEveryone("Heads up @everyone")).toBe(true);
    expect(mentionsEveryone("email everyone@x.com")).toBe(false);
  });

  it("gives two people one DM key whatever the order", () => {
    expect(dmKey("b", "a")).toBe(dmKey("a", "b"));
  });

  it("counts unread messages from others since the last read", () => {
    const msgs = [
      { senderId: "u2", createdAt: t(1) },
      { senderId: "u1", createdAt: t(2) },
      { senderId: "u2", createdAt: t(3), deletedAt: t(4) },
      { senderId: "u3", createdAt: t(5) },
    ];
    expect(unreadCount(msgs, "u1", null)).toBe(2);
    expect(unreadCount(msgs, "u1", t(2))).toBe(1);
    expect(unreadCount(msgs, "u1", t(9))).toBe(0);
  });

  it("shows who has seen a message", () => {
    const members = [
      { userId: "u1", name: "Ana", lastReadAt: t(5) },
      { userId: "u2", name: "Ben", lastReadAt: t(1) },
      { userId: "u3", name: "Cy", lastReadAt: null },
    ];
    expect(seenBy({ createdAt: t(3), senderId: "u9" }, members)).toEqual(["Ana"]);
    expect(seenBy({ createdAt: t(3), senderId: "u1" }, members)).toEqual([]);
  });

  it("lets people edit their own messages for a day", () => {
    const m = { senderId: "u1", createdAt: t(0), deletedAt: null };
    expect(canEdit(m, "u1", new Date(t(0).getTime() + EDIT_WINDOW_MS))).toBe(true);
    expect(canEdit(m, "u1", new Date(t(0).getTime() + EDIT_WINDOW_MS + 1))).toBe(false);
    expect(canEdit(m, "u2", t(1))).toBe(false);
    expect(canEdit({ ...m, deletedAt: t(1) }, "u1", t(2))).toBe(false);
  });

  it("mutes, previews, shares and retention", () => {
    expect(isMuted(t(10), t(5))).toBe(true);
    expect(isMuted(t(1), t(5))).toBe(false);
    expect(isMuted(null)).toBe(false);
    expect(preview("Hello\n\n  team  ")).toBe("Hello team");
    expect(preview("x".repeat(100), 10)).toBe(`${"x".repeat(9)}…`);
    expect(isShareType("JobOrder")).toBe(true);
    expect(isShareType("Payslip")).toBe(false);
    expect(SHAREABLE.JobOrder.href("j1")).toBe("/engineering/jobs/j1");
    expect(retentionCutoff(0)).toBeNull();
    expect(retentionCutoff(30, t(0))!.getTime()).toBe(t(0).getTime() - 30 * 86_400_000);
  });
});
