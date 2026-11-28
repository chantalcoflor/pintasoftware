import { ROLES } from "@/config/roles";
import type { SessionUser } from "@/lib/auth/session";

import { canCreateEvent, hasAnyEditPermission } from "../permissions";
import { calendarFilters, calendarPeople } from "../queries";
import { CalendarView } from "./calendar-view";

/** Server wrapper: loads filters and edit rights, renders the interactive calendar. */
export async function CompanyCalendar({
  user,
  compact = false,
}: {
  user: SessionUser;
  compact?: boolean;
}) {
  const [{ departments }, people] = await Promise.all([calendarFilters(), calendarPeople()]);
  return (
    <CalendarView
      compact={compact}
      departments={departments}
      editableDepartmentIds={departments
        .filter((d) => canCreateEvent(user, [d.code]))
        .map((d) => d.id)}
      canCreateCompanyWide={canCreateEvent(user, [])}
      canEdit={hasAnyEditPermission(user)}
      defaultDepartmentId={user.departmentId}
      roles={Object.values(ROLES).map((r) => ({ key: r.key, label: r.label }))}
      people={people.map((p) => ({ id: p.id, name: p.name ?? p.username }))}
    />
  );
}
