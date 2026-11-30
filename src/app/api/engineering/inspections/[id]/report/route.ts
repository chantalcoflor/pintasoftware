import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { readBlob, saveGenerated } from "@/lib/uploads";
import { renderInspectionPdf } from "@/modules/ops/pdf";

/** Inspection Report PDF (also saved as an upload so it can be sent from the inbox). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requirePermission(["ops.view", "crm.view"]);
    const { id } = await params;
    const i = await db.siteInspection.findUnique({ where: { id }, include: { customer: true, engineer: { select: { name: true } } } });
    if (!i) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const photoRefs = (i.photos as Array<{ uploadId: string; caption?: string }> | null) ?? [];
    const uploads = await db.upload.findMany({ where: { id: { in: [...photoRefs.map((p) => p.uploadId), ...(i.signatureUploadId ? [i.signatureUploadId] : [])] } } });
    const img = async (uploadId: string) => {
      const u = uploads.find((x) => x.id === uploadId);
      if (!u || !["image/jpeg", "image/png"].includes(u.mime)) return null;
      return { data: await readBlob(u.storageKey), format: u.mime === "image/png" ? ("png" as const) : ("jpg" as const) };
    };
    const photos = [];
    for (const p of photoRefs) {
      const b = await img(p.uploadId);
      if (b) photos.push({ ...b, caption: p.caption });
    }
    const pdf = await renderInspectionPdf({
      number: i.number,
      scheduledAt: i.scheduledAt,
      customer: i.customer.name,
      address: i.address,
      engineer: i.engineer?.name ?? null,
      surfaceType: i.surfaceType,
      areaSqm: i.areaSqm,
      checklist: (i.checklist as Array<{ item: string; ok: boolean; note?: string }> | null) ?? [],
      findings: i.findings,
      moistureNotes: i.moistureNotes,
      recommendation: i.recommendation,
      paintSystem: (i.paintSystem as Array<{ productCode: string; role: string; coats: number }> | null) ?? [],
      photos,
      signature: i.signatureUploadId ? await img(i.signatureUploadId) : null,
    });
    if (new URL(req.url).searchParams.has("save")) {
      const up = await saveGenerated(pdf, { name: `Inspection report ${i.number}.pdf`, mime: "application/pdf", ownerId: user.id, folder: `inspections/${i.id}` });
      await db.siteInspection.update({ where: { id: i.id }, data: { reportUploadId: up.id } });
    }
    await audit({ actorId: user.id, action: "EXPORT", entity: "SiteInspection", entityId: i.id });
    return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="Inspection report ${i.number}.pdf"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
