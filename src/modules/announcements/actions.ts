"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { audit } from "@/lib/audit";
import { AuthError, can, requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { isWebsiteApiConfigured } from "@/lib/env";
import { setWebsiteAnnouncement } from "@/lib/integrations/website/client";
import { notify } from "@/lib/notify";

import { checkAudienceAllowed } from "./audience";
import { publishDueAnnouncements } from "./publish";
import { canEdit, posterCapabilities, receiptReport } from "./queries";
import { announcementInput, formToAnnouncement } from "./schemas";

export interface ComposerState {
  error?: string;
  errors?: string[];
  ok?: boolean;
  id?: string;
}

const POST_PERMS = [
  "announcements.postAll",
  "announcements.postDepartment",
  "announcements.postSystem",
] as const;

function revalidateAll(id?: string) {
  revalidatePath("/announcements");
  if (id) revalidatePath(`/announcements/${id}`);
  revalidatePath("/", "layout");
}

export async function saveAnnouncement(
  _prev: ComposerState,
  formData: FormData,
): Promise<ComposerState> {
  let session;
  try {
    session = await requirePermission([...POST_PERMS]);
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : "Not allowed." };
  }
  const { user } = session;
  const parsed = announcementInput.safeParse(formToAnnouncement(formData));
  if (!parsed.success) return { errors: parsed.error.issues.map((i) => i.message) };
  const v = parsed.data;
  const caps = posterCapabilities(user);
  // Department posters always target their own department.
  const departmentIds =
    !caps.postAll && v.audience === "DEPARTMENTS" && user.departmentId
      ? [user.departmentId]
      : v.departmentIds;
  const audienceErr = checkAudienceAllowed(
    { audience: v.audience, roleKeys: v.roleKeys, departmentIds },
    caps,
  );
  if (audienceErr) return { error: audienceErr };
  if (v.publishToWebsite && !caps.postAll)
    return { error: "Only Admin can publish to the website." };

  const data = {
    title: v.title,
    body: v.body,
    audience: v.audience,
    roleKeys: v.audience === "ROLES" ? v.roleKeys : [],
    departmentIds: v.audience === "DEPARTMENTS" ? departmentIds : [],
    priority: v.priority,
    pinned: v.pinned,
    requiresAcknowledgement: v.requiresAcknowledgement,
    publishAt: v.publishAt ?? new Date(),
    expiresAt: v.expiresAt,
  };

  let id: string;
  if (v.id) {
    const existing = await db.announcement.findUnique({ where: { id: v.id } });
    if (!existing) return { error: "That announcement no longer exists." };
    if (!canEdit(user, existing)) return { error: "You can only edit your own announcements." };
    const updated = await db.announcement.update({ where: { id: v.id }, data });
    await audit({
      actorId: user.id,
      action: "UPDATE",
      entity: "Announcement",
      entityId: v.id,
      before: existing,
      after: updated,
    });
    id = updated.id;
  } else {
    const created = await db.announcement.create({ data: { ...data, createdById: user.id } });
    await audit({
      actorId: user.id,
      action: "CREATE",
      entity: "Announcement",
      entityId: created.id,
      after: created,
    });
    id = created.id;
  }

  if (v.publishToWebsite && isWebsiteApiConfigured()) {
    await setWebsiteAnnouncement(
      { enabled: true, text: v.title, href: v.websiteHref ?? null },
      { type: "Announcement", id },
    );
    await db.announcement.update({ where: { id }, data: { publishedToWebsite: true } });
    await audit({
      actorId: user.id,
      action: "UPDATE",
      entity: "WebsiteAnnouncementBar",
      entityId: id,
      after: { text: v.title, href: v.websiteHref },
    });
  }

  await publishDueAnnouncements();
  revalidateAll(id);
  return { ok: true, id };
}

export async function deleteAnnouncement(id: string): Promise<{ error?: string }> {
  const { user } = await requirePermission([...POST_PERMS]);
  const existing = await db.announcement.findUnique({ where: { id } });
  if (!existing) return { error: "Already deleted." };
  if (!canEdit(user, existing)) return { error: "You can only delete your own announcements." };
  await db.announcement.delete({ where: { id } });
  await audit({
    actorId: user.id,
    action: "DELETE",
    entity: "Announcement",
    entityId: id,
    before: existing,
  });
  revalidateAll();
  redirect("/announcements");
}

export async function markAnnouncementRead(id: string): Promise<void> {
  const { user } = await requirePermission();
  await db.announcementRead.upsert({
    where: { announcementId_userId: { announcementId: id, userId: user.id } },
    create: { announcementId: id, userId: user.id },
    update: {},
  });
  revalidateAll(id);
}

export async function acknowledgeAnnouncement(id: string): Promise<void> {
  const { user } = await requirePermission();
  const now = new Date();
  await db.announcementRead.upsert({
    where: { announcementId_userId: { announcementId: id, userId: user.id } },
    create: { announcementId: id, userId: user.id, readAt: now, acknowledgedAt: now },
    update: { acknowledgedAt: now },
  });
  revalidateAll(id);
}

/** Remind target users who haven't read (or acknowledged, when required). */
export async function sendReceiptReminder(id: string): Promise<{ sent: number; error?: string }> {
  const { user } = await requirePermission([...POST_PERMS]);
  const report = await receiptReport(id);
  if (!report) return { sent: 0, error: "Announcement not found." };
  if (!(can(user, "announcements.postAll") || report.announcement.createdById === user.id)) {
    return { sent: 0, error: "Only the author can send reminders." };
  }
  const a = report.announcement;
  const pending = report.rows
    .filter((r) => (a.requiresAcknowledgement ? !r.acknowledgedAt : !r.readAt))
    .map((r) => r.userId);
  const sent = await notify(pending, {
    kind: "announcement",
    title: `Reminder: ${a.title}`,
    body: a.requiresAcknowledgement
      ? "Please read and acknowledge this announcement."
      : "Please read this announcement.",
    href: `/announcements/${a.id}`,
  });
  await audit({
    actorId: user.id,
    action: "REMIND",
    entity: "Announcement",
    entityId: id,
    after: { sent },
  });
  return { sent };
}
