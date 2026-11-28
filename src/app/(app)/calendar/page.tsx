import type { Metadata } from "next";

import { requireUser } from "@/lib/auth/permissions";
import { CompanyCalendar } from "@/modules/calendar/components/company-calendar";
import { hasAnyEditPermission } from "@/modules/calendar/permissions";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage() {
  const { user } = await requireUser({ path: "/calendar" });
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Company calendar</h1>
        <p className="text-sm text-muted-foreground">
          Holidays, paydays, leave, jobs, inspections and production fill in automatically.
          {hasAnyEditPermission(user) ? " Click or drag on the calendar to add an event." : ""}
        </p>
      </div>
      <CompanyCalendar user={user} />
    </div>
  );
}
