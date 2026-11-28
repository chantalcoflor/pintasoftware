import type { Metadata } from "next";

import { requireUser } from "@/lib/auth/permissions";
import { ImportWizard } from "@/modules/hr/components/import-wizard";

export const metadata: Metadata = { title: "Import employees" };

export default async function ImportPage() {
  await requireUser({ permission: "hr.manage", path: "/admin/hr/import" });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Import employees</h1>
        <p className="text-sm text-muted-foreground">
          Upload a CSV or Excel file, check the preview, then import the valid rows. Each row goes
          through the same checks as “Add employee”.
        </p>
      </div>
      <ImportWizard />
    </div>
  );
}
