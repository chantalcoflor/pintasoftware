import type { Metadata } from "next";

import { NotLinked } from "@/components/common/not-linked";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toManilaYmd } from "@/lib/dates";
import { FileLeaveForm } from "@/modules/leave/components/file-leave-form";

export const metadata: Metadata = { title: "File leave" };

export default async function FileLeavePage() {
  const { user } = await requireUser({ permission: "me.leave", path: "/me/leave/new" });
  const emp = user.employeeId ? await db.employee.findUnique({ where: { id: user.employeeId }, select: { sex: true, status: true } }) : null;
  if (!emp) return <NotLinked title="File leave" />;
  const types = await db.leaveType.findMany({
    where: { isActive: true, OR: [{ genderRestriction: null }, ...(emp.sex ? [{ genderRestriction: emp.sex }] : [])] },
    orderBy: { sortOrder: "asc" },
  });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">File leave</h1>
        <p className="text-muted-foreground text-sm">Rest days and holidays in your dates aren&apos;t charged.</p>
      </div>
      <FileLeaveForm
        today={toManilaYmd()}
        types={types
          .filter((t) => !t.requiresRegular || emp.status === "REGULAR")
          .map((t) => ({ id: t.id, name: t.name, note: t.legalBasis }))}
      />
    </div>
  );
}
