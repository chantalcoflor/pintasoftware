/**
 * Pure audience rules for announcements (no DB access, fully unit-tested).
 *   ALL         → every user
 *   ROLES       → users whose roleKey is in roleKeys
 *   DEPARTMENTS → users whose departmentId is in departmentIds
 *   PRIVATE     → nobody but the author (drafts)
 */
export type AudienceKind = "ALL" | "ROLES" | "DEPARTMENTS" | "PRIVATE";

export interface AudienceSpec {
  audience: AudienceKind;
  roleKeys: readonly string[];
  departmentIds: readonly string[];
  createdById?: string | null;
}

export interface AudienceUser {
  id: string;
  roleKey: string;
  departmentId: string | null;
}

export function isVisibleTo(a: AudienceSpec, user: AudienceUser): boolean {
  if (a.createdById && a.createdById === user.id) return true;
  switch (a.audience) {
    case "ALL":
      return true;
    case "ROLES":
      return a.roleKeys.includes(user.roleKey);
    case "DEPARTMENTS":
      return user.departmentId !== null && a.departmentIds.includes(user.departmentId);
    default:
      return false;
  }
}

/** Ids of the users an announcement targets (the author is not counted unless matched). */
export function resolveAudience(a: AudienceSpec, users: readonly AudienceUser[]): string[] {
  const out = new Set<string>();
  const spec = { ...a, createdById: null };
  for (const u of users) if (isVisibleTo(spec, u)) out.add(u.id);
  return [...out];
}

export interface PosterCapabilities {
  postAll: boolean;
  postDepartment: boolean;
  postSystem: boolean;
  departmentId: string | null;
}

/** Server-side check of what audience a poster may target. Returns an error message or null. */
export function checkAudienceAllowed(
  a: Pick<AudienceSpec, "audience" | "roleKeys" | "departmentIds">,
  p: PosterCapabilities,
): string | null {
  if (p.postAll) {
    if (a.audience === "ROLES" && a.roleKeys.length === 0) return "Pick at least one role.";
    if (a.audience === "DEPARTMENTS" && a.departmentIds.length === 0)
      return "Pick at least one department.";
    return null;
  }
  if (p.postSystem && a.audience === "ALL") return null;
  if (p.postDepartment) {
    if (!p.departmentId) return "Your account isn't linked to a department.";
    if (a.audience !== "DEPARTMENTS") return "You can only post to your own department.";
    if (a.departmentIds.length !== 1 || a.departmentIds[0] !== p.departmentId) {
      return "You can only post to your own department.";
    }
    return null;
  }
  if (p.postSystem) return "System notices go to everyone.";
  return "You can't post announcements.";
}

/** Audience options a poster may choose in the composer. */
export function allowedAudienceKinds(p: PosterCapabilities): AudienceKind[] {
  if (p.postAll) return ["ALL", "ROLES", "DEPARTMENTS"];
  const kinds: AudienceKind[] = [];
  if (p.postSystem) kinds.push("ALL");
  if (p.postDepartment && p.departmentId) kinds.push("DEPARTMENTS");
  return kinds;
}
