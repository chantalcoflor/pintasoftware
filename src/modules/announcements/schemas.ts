import { z } from "zod";

export const PRIORITIES = ["NORMAL", "IMPORTANT", "URGENT"] as const;
export const AUDIENCES = ["ALL", "ROLES", "DEPARTMENTS"] as const;

const optionalDate = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (!v || !v.trim()) return null;
    // datetime-local values are Manila wall-clock time ("2026-12-01T08:00")
    const hasZone = /([zZ]|[+-]\d{2}:\d{2})$/.test(v);
    const withSeconds = /T\d{2}:\d{2}$/.test(v) ? `${v}:00` : v;
    const iso = hasZone ? v : `${withSeconds}+08:00`;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: "custom", message: "Invalid date" });
      return z.NEVER;
    }
    return d;
  });

export const announcementInput = z
  .object({
    id: z.string().optional(),
    title: z.string().trim().min(3, "Add a title (at least 3 characters).").max(160),
    body: z.string().trim().min(1, "Write the announcement.").max(20_000),
    audience: z.enum(AUDIENCES),
    roleKeys: z.array(z.string()).default([]),
    departmentIds: z.array(z.string()).default([]),
    priority: z.enum(PRIORITIES).default("NORMAL"),
    pinned: z.boolean().default(false),
    requiresAcknowledgement: z.boolean().default(false),
    publishAt: optionalDate,
    expiresAt: optionalDate,
    publishToWebsite: z.boolean().default(false),
    websiteHref: z.string().trim().max(300).optional(),
  })
  .refine((v) => !v.expiresAt || !v.publishAt || v.expiresAt > v.publishAt, {
    message: "Expiry must be after the publish time.",
    path: ["expiresAt"],
  })
  .refine(
    (v) => !v.websiteHref || v.websiteHref.startsWith("/") || v.websiteHref.startsWith("https://"),
    {
      message: "Website link must be a site path (/…) or an https:// URL.",
      path: ["websiteHref"],
    },
  );

export type AnnouncementInput = z.infer<typeof announcementInput>;

/** Parse the composer's FormData into the schema's input shape. */
export function formToAnnouncement(fd: FormData) {
  return {
    id: (fd.get("id") as string) || undefined,
    title: String(fd.get("title") ?? ""),
    body: String(fd.get("body") ?? ""),
    audience: String(fd.get("audience") ?? "ALL"),
    roleKeys: fd.getAll("roleKeys").map(String),
    departmentIds: fd.getAll("departmentIds").map(String),
    priority: String(fd.get("priority") ?? "NORMAL"),
    pinned: fd.get("pinned") === "on",
    requiresAcknowledgement: fd.get("requiresAcknowledgement") === "on",
    publishAt: (fd.get("publishAt") as string) || undefined,
    expiresAt: (fd.get("expiresAt") as string) || undefined,
    publishToWebsite: fd.get("publishToWebsite") === "on",
    websiteHref: (fd.get("websiteHref") as string) || undefined,
  };
}
