import type { Metadata } from "next";

import { ROLES } from "@/config/roles";
import { requireUser } from "@/lib/auth/permissions";
import { CalendarView } from "@/modules/calendar/components/calendar-view";
import { canCreateEvent, hasAnyEditPermission } from "@/modules/calendar/permissions";
import { calendarFilters, calendarPeople } from "@/modules/calendar/queries";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage() {
  const { user } = await requireUser({ path: "/calendar" });
  const [{ departments }, people] = await Promise.all([calendarFilters(), calendarPeople()]);
  const canEdit = hasAnyEditPermission(user);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Company calendar</h1>
        <p className="text-sm text-muted-foreground">
          Holidays, paydays, leave, jobs, inspections and production fill in automatically.
          {canEdit ? " Click or drag on the calendar to add an event." : ""}
        </p>
      </div>
      <CalendarView
        departments={departments}
        editableDepartmentIds={departments
          .filter((d) => canCreateEvent(user, [d.code]))
          .map((d) => d.id)}
        canCreateCompanyWide={canCreateEvent(user, [])}
        canEdit={canEdit}
        defaultDepartmentId={user.departmentId}
        roles={Object.values(ROLES).map((r) => ({ key: r.key, label: r.label }))}
        people={people.map((p) => ({ id: p.id, name: p.name ?? p.username }))}
      />
    </div>
  );
}
