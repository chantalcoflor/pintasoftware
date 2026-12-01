import { Download, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can, requireUser } from "@/lib/auth/permissions";
import { ShareToChat } from "@/modules/chat/components/share-to-chat";
import { chatsForShare } from "@/modules/chat/service";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { InspectionForm, InspectionPhotoUpload, SignaturePad } from "@/modules/ops/components/engineering-client";

export const metadata: Metadata = { title: "Inspection" };

export default async function InspectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requireUser({ permission: ["ops.view", "crm.view"], path: `/engineering/inspections/${id}` });
  const i = await db.siteInspection.findUnique({ where: { id }, include: { customer: true, engineer: { select: { name: true } }, lead: { select: { id: true, reference: true } }, quotations: { select: { id: true, number: true, status: true } } } });
  if (!i) notFound();
  const editable = can(user, "ops.manage") && i.status !== "CANCELLED";
  const photos = (i.photos as Array<{ uploadId: string; caption?: string }> | null) ?? [];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            <Link href="/engineering/inspections" className="underline-offset-4 hover:underline">
              Inspections
            </Link>{" "}
            / {i.number}
          </p>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
            {i.number} <StatusBadge status={i.status === "DONE" ? "APPROVED" : i.status === "CANCELLED" ? "CANCELLED" : "PENDING"} label={i.status.charAt(0) + i.status.slice(1).toLowerCase()} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {i.customer.name} · {i.scheduledAt ? formatManila(i.scheduledAt, "EEE, MMM d, h:mm a") : "not scheduled"} · {i.engineer?.name ?? "no engineer"}
            {i.lead ? ` · ${i.lead.reference}` : ""}
          </p>
          <a className="inline-flex min-h-9 items-center gap-1 text-sm underline-offset-4 hover:underline" href={`https://maps.google.com/?q=${encodeURIComponent(i.address)}`} target="_blank" rel="noreferrer">
            {i.address} <ExternalLink className="size-3" aria-hidden />
          </a>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" render={<a href={`/api/engineering/inspections/${i.id}/report?save=1`} download />}>
            <Download data-icon="inline-start" /> Inspection report (PDF)
          </Button>
          {can(user, "crm.manage") ? (
            <Button render={<Link href={`/engineering/quotations/new?inspection=${i.id}`} />}>Create quotation</Button>
          ) : null}
          {can(user, "chat.use") ? <ShareToChat type="SiteInspection" id={i.id} label={`${i.number} · ${i.customer.name}`} chats={await chatsForShare(user.id)} /> : null}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader>
            <CardTitle>Inspection form</CardTitle>
            <CardDescription>Fill it on site from a phone. The paint-system suggestion follows the website&apos;s recommendations.</CardDescription>
          </CardHeader>
          <CardContent>
            <InspectionForm
              editable={editable}
              i={{
                id: i.id,
                surfaceType: i.surfaceType,
                areaSqm: i.areaSqm,
                checklist: (i.checklist as Array<{ item: string; ok: boolean; note?: string }> | null) ?? [],
                findings: i.findings,
                moistureNotes: i.moistureNotes,
                recommendation: i.recommendation,
                paintSystem: (i.paintSystem as Array<{ productCode: string; role: string; coats: number }> | null) ?? [],
                status: i.status,
              }}
            />
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Photos</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {photos.map((p) => (
                  <figure key={p.uploadId}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- private, permission-checked file */}
                    <img src={`/api/files/${p.uploadId}`} alt={p.caption || "Site photo"} className="aspect-square w-full rounded-lg border object-cover" loading="lazy" />
                    {p.caption ? <figcaption className="text-xs text-muted-foreground">{p.caption}</figcaption> : null}
                  </figure>
                ))}
              </div>
              {editable ? <InspectionPhotoUpload inspectionId={i.id} /> : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Customer signature</CardTitle>
            </CardHeader>
            <CardContent>
              {i.signatureUploadId ? (
                // eslint-disable-next-line @next/next/no-img-element -- private, permission-checked file
                <img src={`/api/files/${i.signatureUploadId}`} alt="Customer signature" className="h-24 rounded border bg-white" />
              ) : editable ? (
                <SignaturePad inspectionId={i.id} />
              ) : (
                <p className="text-sm text-muted-foreground">Not signed.</p>
              )}
            </CardContent>
          </Card>
          {i.quotations.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Quotations</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="text-sm">
                  {i.quotations.map((q) => (
                    <li key={q.id}>
                      <Link className="underline-offset-4 hover:underline" href={`/engineering/quotations/${q.id}`}>
                        {q.number}
                      </Link>{" "}
                      · {q.status.toLowerCase()}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
