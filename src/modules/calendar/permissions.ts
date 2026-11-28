/**
 * Calendar edit and visibility rules. Pure functions (no DB) so they can be
 * unit-tested; actions resolve department ids → codes before calling them.
 *
 *  - calendar.editAll         → every event, including company-wide ones
 *  - calendar.editEngineering → events whose departments are all engineering-side
 *  - calendar.editIT          → IT-department events
 *  - anyone with an edit permission → their own events
 *  - auto events (holidays, paydays, leave, jobs…) are never editable
 */

export const ENGINEERING_DEPT_CODES = [
  "ENGINEERING",
  "PRODUCTION",
  "WAREHOUSE",
  "OPERATIONS",
  "FIELD",
  "MAINTENANCE",
] as const;
export const IT_DEPT_CODES = ["IT"] as const;

export interface CalendarActor {
  id: string;
  roleKey: string;
  departmentId: string | null;
  permissions: ReadonlySet<string>;
}

export interface EventScope {
  createdById: string | null;
  /** Department CODES the event belongs to; empty = company-wide */
  departmentCodes: readonly string[];
  readOnly?: boolean;
}

export function hasAnyEditPermission(user: Pick<CalendarActor, "permissions">): boolean {
  return (
    user.permissions.has("calendar.editAll") ||
    user.permissions.has("calendar.editEngineering") ||
    user.permissions.has("calendar.editIT")
  );
}

/** May this user create (or move an event into) the given department scope? */
export function canCreateEvent(
  user: Pick<CalendarActor, "permissions">,
  departmentCodes: readonly string[],
): boolean {
  if (user.permissions.has("calendar.editAll")) return true;
  if (departmentCodes.length === 0) return false; // company-wide needs editAll
  const within = (allowed: readonly string[]) => departmentCodes.every((c) => allowed.includes(c));
  if (user.permissions.has("calendar.editEngineering") && within(ENGINEERING_DEPT_CODES))
    return true;
  if (user.permissions.has("calendar.editIT") && within(IT_DEPT_CODES)) return true;
  return false;
}

export function canEditEvent(
  user: Pick<CalendarActor, "id" | "permissions">,
  event: EventScope,
): boolean {
  if (event.readOnly) return false;
  if (!hasAnyEditPermission(user)) return false;
  if (user.permissions.has("calendar.editAll")) return true;
  if (event.createdById && event.createdById === user.id) return true;
  return canCreateEvent(user, event.departmentCodes);
}

export interface VisibilityScope {
  visibility: "ALL" | "ROLES" | "DEPARTMENTS" | "PRIVATE";
  roleKeys: readonly string[];
  departmentIds: readonly string[];
  createdById: string | null;
  attendeeIds: readonly string[];
}

export function canSeeEvent(user: CalendarActor, event: VisibilityScope): boolean {
  if (user.permissions.has("calendar.editAll")) return true;
  if (event.createdById === user.id || event.attendeeIds.includes(user.id)) return true;
  switch (event.visibility) {
    case "ALL":
      return true;
    case "ROLES":
      return event.roleKeys.includes(user.roleKey);
    case "DEPARTMENTS":
      return user.departmentId !== null && event.departmentIds.includes(user.departmentId);
    case "PRIVATE":
      return false;
  }
}
