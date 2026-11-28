import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, can, requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { readBlob } from "@/lib/uploads";

/**
 * Serves an upload after a permission check. Confidential files (201 documents,
 * notices) are visible to HR, to their owner, and to the employee they belong to.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requirePermission();
    const { id } = await params;
    const upload = await db.upload.findUnique({
      where: { id },
      include: {
        documents: { select: { employeeId: true } },
        employeePhoto: { select: { id: true, isApplicatorField: true } },
        leaveRequests: { select: { employeeId: true } },
      },
    });
    if (!upload) return NextResponse.json({ error: { code: "not_found" } }, { status: 404 });
    const relatedEmployees = [
      ...upload.documents.map((d) => d.employeeId),
      ...upload.leaveRequests.map((l) => l.employeeId),
      ...(upload.employeePhoto ? [upload.employeePhoto.id] : []),
    ];
    const allowed =
      upload.ownerId === user.id ||
      (user.employeeId !== null && relatedEmployees.includes(user.employeeId)) ||
      can(user, "hr.manage") ||
      (upload.sensitivity === "NORMAL" &&
        (can(user, "hr.view") || (upload.employeePhoto && can(user, "hr.crewList")))) ||
      (upload.leaveRequests.length > 0 && can(user, "leave.approve"));
    // 404 instead of 403 so ids can't be probed.
    if (!allowed) return NextResponse.json({ error: { code: "not_found" } }, { status: 404 });
    if (upload.sensitivity === "CONFIDENTIAL" && upload.ownerId !== user.id) {
      await audit({
        actorId: user.id,
        action: "READ_SENSITIVE",
        entity: "Upload",
        entityId: upload.id,
      });
    }
    const data = await readBlob(upload.storageKey);
    const download = new URL(request.url).searchParams.has("download");
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": upload.mime,
        "Content-Length": String(data.length),
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${encodeURIComponent(upload.originalName)}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof AuthError)
      return NextResponse.json({ error: { code: "unauthorized" } }, { status: e.status });
    throw e;
  }
}
