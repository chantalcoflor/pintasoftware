import "server-only";

import { db } from "@/lib/db";
import { notify, usersWithRoles } from "@/lib/notify";
import { cancelLeave } from "@/modules/leave/service";

/**
 * What a separation changes outside HR (Stage 13 follow-through): leave after the last working
 * day is cancelled (balances restored), open job crews drop them, waiting self-service requests
 * close, and their phone stops receiving notifications once the login is off.
 */
export async function afterSeparation(employeeId: string, lastWorkingDay: string, actorId: string) {
  const last = new Date(`${lastWorkingDay}T00:00:00Z`);
  const summary: string[] = [];

  const leaves = await db.leaveRequest.findMany({ where: { employeeId, startDate: { gt: last }, status: { in: ["PENDING", "SUPERVISOR_APPROVED", "APPROVED"] } }, select: { id: true } });
  for (const l of leaves) await cancelLeave(actorId, l.id, true).catch(() => undefined);
  if (leaves.length) summary.push(`${leaves.length} leave request(s) after the last day cancelled`);

  const crews = await db.jobAssignment.findMany({ where: { employeeId, jobOrder: { status: { in: ["PLANNED", "ONGOING", "ON_HOLD"] }, OR: [{ endDate: null }, { endDate: { gt: last } }] } }, include: { jobOrder: { select: { number: true } }, employee: { select: { firstName: true, lastName: true } } } });
  if (crews.length) {
    await db.jobAssignment.deleteMany({ where: { id: { in: crews.map((c) => c.id) } } });
    const name = `${crews[0]!.employee.firstName} ${crews[0]!.employee.lastName}`;
    await notify(await usersWithRoles(["ENGINEERING"]), { kind: "JOB", title: `${name} is leaving: crews updated`, body: `Removed from ${crews.map((c) => c.jobOrder.number).join(", ")}. Assign a replacement.`, href: "/engineering/jobs" });
    summary.push(`removed from ${crews.length} open job crew(s)`);
  }

  const reqs = await db.selfServiceRequest.updateMany({ where: { employeeId, status: "PENDING" }, data: { status: "CANCELLED", decisionNote: "Separated" } });
  if (reqs.count) summary.push(`${reqs.count} waiting request(s) closed`);
  return summary;
}

/** When the login is switched off (last working day passed): no kiosk PIN, no phone notifications. */
export async function revokeAccessTraces(userId: string) {
  await db.user.update({ where: { id: userId }, data: { kioskPinHash: null } });
  await db.pushSubscription.deleteMany({ where: { userId } });
}
