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
    // Module files by storage folder: inbox/…, quotations/…, inspections/…, jobs/<jobId>/…,
    // purchase-orders/…, expenses/<employeeId>/…, remittances/…
    const folder = upload.storageKey.split("/");
    const byFolder = async () => {
      switch (folder[0]) {
        case "inbox":
        case "quotations":
          return can(user, "inbox.view") || can(user, "crm.view");
        case "inspections":
          return can(user, "ops.view") || can(user, "crm.view");
        case "jobs":
          if (can(user, "ops.view")) return true;
          return Boolean(user.employeeId && folder[1] && (await db.jobAssignment.findFirst({ where: { jobOrderId: folder[1], employeeId: user.employeeId } })));
        case "purchase-orders":
          return can(user, "inventory.view") || can(user, "accounting.view");
        case "expenses":
          return can(user, "accounting.view") || folder[1] === user.employeeId;
        case "remittances":
          return can(user, "accounting.view");
        case "chat":
          // chat/<chatId>/…: members of that conversation only
          return Boolean(folder[1] && (await db.chatMember.findUnique({ where: { chatId_userId: { chatId: folder[1], userId: user.id } } })));
        case "training":
          return can(user, "safety.view") || can(user, "hr.manage") || folder[1] === user.employeeId;
        case "incidents":
          return can(user, "safety.view");
        case "recruitment":
          return can(user, "recruitment.manage");
        case "privacy":
          // privacy/<employeeId>/… holds pay and 201 records: HR and that employee only
          return folder[1] !== "customers" && (can(user, "hr.manage") || (user.employeeId !== null && folder[1] === user.employeeId));
        default:
          return false;
      }
    };
    // Chat attachments are private to the conversation: no HR or role-wide access
    const allowed = folder[0] === "chat" ? upload.ownerId === user.id || (await byFolder()) :
      upload.ownerId === user.id ||
      (await byFolder()) ||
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
