"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

const punchSchema = z.object({
  type: z.enum(["IN", "OUT"]),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  accuracyM: z.number().min(0).max(100_000).optional(),
  deviceTime: z.iso.datetime().optional(),
});

/**
 * Clock in / out from /me. Records server time (device time only for offline
 * punches in Stage 6), GPS when allowed, and the assigned job site name.
 */
export async function punchAction(input: z.input<typeof punchSchema>) {
  const { user } = await requirePermission("me.attendance");
  if (!user.employeeId)
    return { ok: false, error: "Your account isn't linked to an employee record." };
  const data = punchSchema.parse(input);
  const now = new Date();
  const job = await db.jobAssignment.findFirst({
    where: { employeeId: user.employeeId, jobOrder: { status: "ONGOING" } },
    select: { jobOrder: { select: { id: true, siteAddress: true, title: true } } },
  });
  const log = await db.attendanceLog.create({
    data: {
      employeeId: user.employeeId,
      timestamp: now,
      type: data.type,
      source: "WEB",
      lat: data.lat,
      lng: data.lng,
      accuracyM: data.accuracyM,
      jobOrderId: job?.jobOrder.id,
      siteName: job ? job.jobOrder.title : "Naic plant",
    },
  });
  await audit({
    actorId: user.id,
    action: "CREATE",
    entity: "AttendanceLog",
    entityId: log.id,
    after: { type: log.type },
  });
  revalidatePath("/me");
  return { ok: true, at: now.toISOString(), type: data.type, site: log.siteName };
}
