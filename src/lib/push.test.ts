import { beforeEach, describe, expect, it, vi } from "vitest";

const subs = [
  { id: "s1", endpoint: "https://push.example/ok", p256dh: "p", auth: "a" },
  { id: "s2", endpoint: "https://push.example/gone", p256dh: "p", auth: "a" },
];
const deleted: string[] = [];
const sent: Array<{ endpoint: string; body: string }> = [];

vi.mock("@/lib/db", () => ({
  db: {
    pushSubscription: {
      findMany: vi.fn(async () => subs),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => deleted.push(where.id)),
    },
  },
}));
vi.mock("@/lib/env", () => ({
  env: () => ({ VAPID_SUBJECT: "mailto:test@example.com", VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv" }),
  isPushConfigured: () => true,
}));
vi.mock("web-push", () => ({
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn(async (sub: { endpoint: string }, body: string) => {
    if (sub.endpoint.endsWith("/gone")) throw Object.assign(new Error("Gone"), { statusCode: 410 });
    sent.push({ endpoint: sub.endpoint, body });
  }),
}));

describe("sendPush", () => {
  beforeEach(() => {
    deleted.length = 0;
    sent.length = 0;
  });

  it("delivers to live subscriptions and removes gone ones", async () => {
    const { sendPush } = await import("./push");
    const n = await sendPush(["u1"], { title: "Your leave was approved", body: "x".repeat(400), href: "/me/leave", tag: "leave.decided" });
    expect(n).toBe(1);
    expect(deleted).toEqual(["s2"]);
    const payload = JSON.parse(sent[0]!.body);
    expect(payload).toEqual({ title: "Your leave was approved", body: "x".repeat(160), href: "/me/leave", tag: "leave.decided" });
  });

  it("does nothing for nobody", async () => {
    const { sendPush } = await import("./push");
    expect(await sendPush([], { title: "t" })).toBe(0);
  });

  it("pushes only the kinds employees care about", async () => {
    const { PUSH_KINDS } = await import("./push");
    expect([...PUSH_KINDS]).toEqual(expect.arrayContaining(["leave.decided", "payslip.ready", "job.assigned"]));
    expect(PUSH_KINDS.has("inbox.assigned")).toBe(false);
  });
});
