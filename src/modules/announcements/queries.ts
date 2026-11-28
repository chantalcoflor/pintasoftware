import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { can } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

import { allowedAudienceKinds, isVisibleTo, type PosterCapabilities } from "./audience";

export function posterCapabilities(user: SessionUser): PosterCapabilities {
  return {
    postAll: can(user, "announcements.postAll"),
    postDepartment: can(user, "announcements.postDepartment"),
    postSystem: can(user, "announcements.postSystem"),
    departmentId: user.departmentId,
  };
}

export function canPost(user: SessionUser): boolean {
  return allowedAudienceKinds(posterCapabilities(user)).length > 0;
}

/** Authors may edit their own; postAll may edit any. */
export function canEdit(user: SessionUser, a: { createdById: string | null }): boolean {
  return (
    can(user, "announcements.postAll") ||
    (a.createdById !== null && a.createdById === user.id && canPost(user))
  );
}

/** Prisma filter: announcements the user may see (audience), regardless of publish window. */
export function visibleWhere(user: SessionUser): Prisma.AnnouncementWhereInput {
  const or: Prisma.AnnouncementWhereInput[] = [
    { audience: "ALL" },
    { audience: "ROLES", roleKeys: { has: user.roleKey } },
    { createdById: user.id },
  ];
  if (user.departmentId)
    or.push({ audience: "DEPARTMENTS", departmentIds: { has: user.departmentId } });
  return { OR: or };
}

/** Published and not expired. */
export function liveWhere(now = new Date()): Prisma.AnnouncementWhereInput {
  return { publishAt: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] };
}

export type AnnouncementFilter = "all" | "unread" | "ack";

const listInclude = (userId: string) =>
  ({
    reads: { where: { userId }, select: { readAt: true, acknowledgedAt: true } },
    createdBy: { select: { name: true, username: true, roleKey: true } },
  }) satisfies Prisma.AnnouncementInclude;

export type AnnouncementRow = Prisma.AnnouncementGetPayload<{
  include: ReturnType<typeof listInclude>;
}>;

export async function listAnnouncements(
  user: SessionUser,
  opts: { filter?: AnnouncementFilter; limit?: number; includeScheduledOwn?: boolean } = {},
): Promise<AnnouncementRow[]> {
  const now = new Date();
  const filter = opts.filter ?? "all";
  const live = liveWhere(now);
  const and: Prisma.AnnouncementWhereInput[] = [visibleWhere(user)];
  and.push(opts.includeScheduledOwn ? { OR: [live, { createdById: user.id }] } : live);
  if (filter === "unread") and.push({ reads: { none: { userId: user.id } } });
  if (filter === "ack") {
    and.push({
      requiresAcknowledgement: true,
      reads: { none: { userId: user.id, acknowledgedAt: { not: null } } },
    });
  }
  return db.announcement.findMany({
    where: { AND: and },
    include: listInclude(user.id),
    orderBy: [{ pinned: "desc" }, { publishAt: "desc" }],
    take: opts.limit ?? 50,
  });
}

export async function getAnnouncement(id: string, user: SessionUser) {
  const a = await db.announcement.findUnique({ where: { id }, include: listInclude(user.id) });
  if (!a) return null;
  const visible = isVisibleTo(
    {
      audience: a.audience,
      roleKeys: a.roleKeys,
      departmentIds: a.departmentIds,
      createdById: a.createdById,
    },
    { id: user.id, roleKey: user.roleKey, departmentId: user.departmentId },
  );
  if (!visible) return null;
  const now = new Date();
  const live = a.publishAt <= now && (!a.expiresAt || a.expiresAt > now);
  if (!live && !canEdit(user, a)) return null;
  return a;
}

/** Active users an announcement targets. */
export async function targetUsers(a: {
  audience: string;
  roleKeys: string[];
  departmentIds: string[];
}) {
  const where: Prisma.UserWhereInput = { isActive: true };
  if (a.audience === "ROLES") where.roleKey = { in: a.roleKeys };
  else if (a.audience === "DEPARTMENTS") where.employee = { departmentId: { in: a.departmentIds } };
  else if (a.audience !== "ALL") return [];
  return db.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      username: true,
      roleKey: true,
      employee: {
        select: { firstName: true, lastName: true, department: { select: { name: true } } },
      },
    },
    orderBy: { username: "asc" },
  });
}

export async function receiptReport(id: string) {
  const a = await db.announcement.findUnique({ where: { id } });
  if (!a) return null;
  const [users, reads] = await Promise.all([
    targetUsers(a),
    db.announcementRead.findMany({ where: { announcementId: id } }),
  ]);
  const byUser = new Map(reads.map((r) => [r.userId, r]));
  const rows = users.map((u) => {
    const r = byUser.get(u.id);
    return {
      userId: u.id,
      name: u.employee ? `${u.employee.lastName}, ${u.employee.firstName}` : (u.name ?? u.username),
      department: u.employee?.department.name ?? "—",
      roleKey: u.roleKey,
      readAt: r?.readAt ?? null,
      acknowledgedAt: r?.acknowledgedAt ?? null,
    };
  });
  return {
    announcement: a,
    rows,
    total: rows.length,
    read: rows.filter((r) => r.readAt).length,
    acknowledged: rows.filter((r) => r.acknowledgedAt).length,
  };
}

export async function composerOptions() {
  const [departments, roles] = await Promise.all([
    db.department.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
    db.role.findMany({ orderBy: { label: "asc" }, select: { key: true, label: true } }),
  ]);
  return { departments, roles };
}
