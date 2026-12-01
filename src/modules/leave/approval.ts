import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { notify } from "@/lib/notify";

import { markLeaveOnTimesheets } from "./service";

/**
 * Decide one leave request. Approval moves the days from `pending` to `used`
 * on the balance; denial releases `pending`. Approved leave shows on the
 * company calendar (the calendar reads approved leaves directly).
 */
export async function decideLeave(
  leaveId: string,
  decision: "APPROVED" | "REJECTED",
  actorId: string,
  note?: string,
): Promise<void> {
  const leave = await db.$transaction(async (tx) => {
    const before = await tx.leaveRequest.findUniqueOrThrow({
      where: { id: leaveId },
      include: { leaveType: true, employee: { include: { user: { select: { id: true } } } } },
    });
    if (!["PENDING", "SUPERVISOR_APPROVED"].includes(before.status)) {
      throw new Error("This leave request was already decided.");
    }
    const updated = await tx.leaveRequest.update({
      where: { id: leaveId },
      data: {
        status: decision,
        approverId: actorId,
        decidedAt: new Date(),
        decisionNote: note?.trim() || null,
      },
    });
    if (!before.leaveType.unlimited) {
      const year = before.startDate.getUTCFullYear();
      const days = new Prisma.Decimal(before.days);
      const bal = await tx.leaveBalance.findUnique({
        where: {
          employeeId_leaveTypeId_year: {
            employeeId: before.employeeId,
            leaveTypeId: before.leaveTypeId,
            year,
          },
        },
      });
      if (bal) {
        const pending = Prisma.Decimal.max(new Prisma.Decimal(0), bal.pending.minus(days));
        await tx.leaveBalance.update({
          where: { id: bal.id },
          data: decision === "APPROVED" ? { pending, used: bal.used.plus(days) } : { pending },
        });
      }
    }
    await audit(
      {
        actorId,
        action: decision === "APPROVED" ? "APPROVE" : "REJECT",
        entity: "LeaveRequest",
        entityId: leaveId,
        before: { status: before.status },
        after: { status: updated.status, note: updated.decisionNote },
      },
      tx,
    );
    return before;
  });
  if (decision === "APPROVED") {
    await markLeaveOnTimesheets(leaveId);
    await (await import("@/modules/automations/engine")).fireAndForget("leave.approved", leaveId);
  }
  const userId = leave.employee.user?.id;
  if (userId) {
    const range =
      leave.startDate.getTime() === leave.endDate.getTime()
        ? formatManila(leave.startDate.toISOString().slice(0, 10))
        : `${formatManila(leave.startDate.toISOString().slice(0, 10))} – ${formatManila(leave.endDate.toISOString().slice(0, 10))}`;
    await notify([userId], {
      kind: "leave.decided",
      title:
        decision === "APPROVED"
          ? `Leave approved: ${leave.leaveType.name}`
          : `Leave not approved: ${leave.leaveType.name}`,
      body: `${range}${note ? `\nNote: ${note}` : ""}`,
      href: "/me/leave",
      email: true,
    });
  }
}
