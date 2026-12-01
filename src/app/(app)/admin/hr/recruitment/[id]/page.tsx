import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { AddApplicantForm, ApplicantControls, OpeningForm } from "@/modules/hr/components/recruitment-client";

export const metadata: Metadata = { title: "Opening" };

const COLUMNS = [
  ["APPLIED", "Applied"],
  ["SCREENING", "Screening"],
  ["INTERVIEW", "Interview"],
  ["OFFER", "Offer"],
  ["HIRED", "Hired"],
  ["REJECTED", "Rejected"],
] as const;

const local = (d: Date) => new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 16);

export default async function OpeningPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireUser({ permission: "recruitment.manage", path: `/admin/hr/recruitment/${id}` });
  const [o, departments] = await Promise.all([
    db.jobOpening.findUnique({ where: { id }, include: { applicants: { where: { deletedAt: null }, orderBy: { createdAt: "asc" } } } }),
    db.department.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!o) notFound();
  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs text-muted-foreground">
          <Link href="/admin/hr/recruitment" className="hover:underline">
            Recruitment
          </Link>
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{o.title}</h1>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Add an applicant</CardTitle>
        </CardHeader>
        <CardContent>
          <AddApplicantForm openingId={o.id} />
        </CardContent>
      </Card>
      <section aria-label="Pipeline" className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        {COLUMNS.map(([stage, label]) => {
          const list = o.applicants.filter((a) => a.stage === stage);
          return (
            <div key={stage} className="space-y-2 rounded-xl bg-muted/40 p-2" role="region" aria-label={label}>
              <h2 className="px-1 text-sm font-semibold">
                {label} <span className="font-normal text-muted-foreground">({list.length})</span>
              </h2>
              {list.map((a) => (
                <Card key={a.id} size="sm">
                  <CardContent className="space-y-2 text-sm">
                    <p className="font-medium">{a.name}</p>
                    <p className="text-xs break-words text-muted-foreground">
                      {[a.phone, a.email].filter(Boolean).join(" · ") || "No contact"}
                      {a.interviewAt ? ` · interview ${formatManila(a.interviewAt, "MMM d, h:mm a")}` : ""}
                    </p>
                    {a.resumeUploadId ? (
                      <a className="text-xs font-medium underline underline-offset-2" href={`/api/files/${a.resumeUploadId}`} target="_blank" rel="noreferrer">
                        Résumé
                      </a>
                    ) : null}
                    {a.stage === "HIRED" ? (
                      a.hiredEmployeeId ? (
                        <Link className="text-xs font-medium underline underline-offset-2" href={`/admin/hr/employees/${a.hiredEmployeeId}`}>
                          201 file
                        </Link>
                      ) : null
                    ) : (
                      <>
                        <ApplicantControls id={a.id} name={a.name} stage={a.stage} notes={a.notes ?? ""} interviewAt={a.interviewAt ? local(a.interviewAt) : ""} />
                        {a.stage === "OFFER" ? (
                          <Link className={buttonVariants({ size: "sm", className: "w-full" })} href={`/admin/hr/employees/new?applicant=${a.id}`}>
                            Convert to employee
                          </Link>
                        ) : null}
                      </>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          );
        })}
      </section>
      <Card>
        <CardHeader>
          <CardTitle>Opening details</CardTitle>
        </CardHeader>
        <CardContent>
          <OpeningForm departments={departments} initial={{ id: o.id, title: o.title, departmentId: o.departmentId, description: o.description, isOpen: o.isOpen }} />
        </CardContent>
      </Card>
    </div>
  );
}
