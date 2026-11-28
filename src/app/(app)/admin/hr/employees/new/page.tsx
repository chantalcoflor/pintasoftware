import type { Metadata } from "next";

import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { NewEmployeeWizard } from "@/modules/hr/components/new-employee-wizard";
import { getFormOptions } from "@/modules/hr/queries";

export const metadata: Metadata = { title: "Add employee" };

export default async function NewEmployeePage() {
  await requireUser({ permission: "hr.manage", path: "/admin/hr/employees/new" });
  const [opts, minWage] = await Promise.all([
    getFormOptions(),
    db.minimumWage.findFirst({ where: { region: "IV-A" }, orderBy: { effectiveFrom: "desc" } }),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Add employee</h1>
        <p className="text-sm text-muted-foreground">
          Creates the 201 record, the onboarding checklist and (optionally) a Pinta login.
        </p>
      </div>
      <NewEmployeeWizard
        departments={opts.departments}
        positions={opts.positions}
        schedules={opts.schedules}
        supervisors={opts.supervisors}
        roles={opts.roles}
        minimumDailyCentavos={minWage?.dailyCentavos ?? null}
        today={toManilaYmd()}
      />
    </div>
  );
}
