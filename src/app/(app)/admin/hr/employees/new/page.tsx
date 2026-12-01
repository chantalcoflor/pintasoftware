import type { Metadata } from "next";

import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { NewEmployeeWizard } from "@/modules/hr/components/new-employee-wizard";
import { getFormOptions } from "@/modules/hr/queries";

export const metadata: Metadata = { title: "Add employee" };

export default async function NewEmployeePage({ searchParams }: { searchParams: Promise<{ applicant?: string }> }) {
  await requireUser({ permission: "hr.manage", path: "/admin/hr/employees/new" });
  const applicantId = (await searchParams).applicant;
  const applicant = applicantId ? await db.applicant.findUnique({ where: { id: applicantId }, include: { jobOpening: { select: { departmentId: true } } } }) : null;
  const [first, ...rest] = (applicant?.name ?? "").trim().split(/\s+/);
  const prefill = applicant ? { firstName: rest.length ? first : "", lastName: rest.length ? rest.join(" ") : (first ?? ""), mobile: applicant.phone ?? "", personalEmail: applicant.email ?? "", departmentId: applicant.jobOpening.departmentId ?? "" } : undefined;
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
          {applicant ? ` Filled in from ${applicant.name}'s application; they start as probationary.` : ""}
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
        prefill={prefill}
        applicantId={applicant && applicant.stage !== "HIRED" ? applicant.id : undefined}
      />
    </div>
  );
}
