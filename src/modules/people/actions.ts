"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { isYmd, toManilaYmd } from "@/lib/dates";
import { pesosToCentavos } from "@/lib/money";
import { notify, usersWithRoles } from "@/lib/notify";
import { saveUpload, UploadError } from "@/lib/uploads";

import { overallRating, suggestRating, type KpiScore, type KpiTemplate } from "./kpi";

export interface PeopleResult {
  ok: boolean;
  error?: string;
  message?: string;
  id?: string;
}

const id = z.string().min(5).max(40);
const ymd = z.string().refine(isYmd, "Pick a date.");
const day = (v: string) => new Date(`${v}T00:00:00Z`);
const fail = (e: unknown, fallback: string): PeopleResult => ({ ok: false, error: e instanceof UploadError || e instanceof z.ZodError ? (e instanceof z.ZodError ? (e.issues[0]?.message ?? fallback) : e.message) : fallback });

// ── Performance ─────────────────────────────────────────────────────────────

const kpiSchema = z.array(z.object({ key: z.string().min(1).max(40), label: z.string().trim().min(2).max(100), unit: z.string().max(20), target: z.coerce.number(), lowerIsBetter: z.boolean().optional() })).max(12);

export async function savePositionKpisAction(positionId: string, kpis: KpiTemplate[]): Promise<PeopleResult> {
  const { user } = await requirePermission("hr.manage");
  const v = kpiSchema.safeParse(kpis);
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Check the KPIs." };
  await db.position.update({ where: { id: id.parse(positionId) }, data: { kpis: v.data as never } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "Position", entityId: positionId, after: { kpis: v.data } });
  revalidatePath("/admin/hr/performance");
  return { ok: true, message: "KPIs saved." };
}

/** Opens a review for each current employee (probationary staff keep their probation evaluations). */
export async function startCycleAction(cycle: string): Promise<PeopleResult> {
  const { user } = await requirePermission("hr.manage");
  const name = z.string().trim().min(4, "Name the cycle, e.g. 2026 annual.").max(40).safeParse(cycle);
  if (!name.success) return { ok: false, error: name.error.issues[0]?.message };
  const emps = await db.employee.findMany({ where: { status: { in: ["REGULAR", "CONTRACTUAL", "PROJECT_BASED"] } }, select: { id: true, position: { select: { kpis: true } } } });
  const r = await db.performanceReview.createMany({
    data: emps.map((e) => ({ employeeId: e.id, cycle: name.data, kpis: (((e.position?.kpis as KpiTemplate[] | null) ?? []).map((k) => ({ ...k, actual: null, rating: null })) satisfies KpiScore[]) as never })),
    skipDuplicates: true,
  });
  await audit({ actorId: user.id, action: "CREATE", entity: "PerformanceCycle", entityId: name.data, after: { reviews: r.count } });
  const users = await db.user.findMany({ where: { employeeId: { in: emps.map((e) => e.id) }, isActive: true }, select: { id: true } });
  await notify(users.map((u) => u.id), { kind: "hr.review", title: `${name.data} review: add your self-review`, href: "/me/review" });
  revalidatePath("/admin/hr/performance");
  return { ok: true, message: `${r.count} review(s) opened.` };
}

export async function saveReviewAction(input: { id: string; kpis: KpiScore[]; managerReview: string; rating?: number | null; complete: boolean }): Promise<PeopleResult> {
  const { user } = await requirePermission("hr.manage");
  try {
    const kpis = z.array(z.object({ key: z.string(), label: z.string(), unit: z.string(), target: z.coerce.number(), lowerIsBetter: z.boolean().optional(), actual: z.number().nullable(), rating: z.number().int().min(1).max(5).nullable() })).parse(input.kpis);
    const scored = kpis.map((k) => ({ ...k, rating: k.rating ?? suggestRating(k, k.actual) }));
    const rating = input.rating ?? overallRating(scored);
    if (input.complete && !rating) return { ok: false, error: "Give a 1–5 rating before completing." };
    const r = await db.performanceReview.update({ where: { id: id.parse(input.id) }, data: { kpis: scored as never, managerReview: input.managerReview.slice(0, 5000), rating, reviewerId: user.id, ...(input.complete ? { completedAt: new Date() } : {}) }, include: { employee: { include: { user: { select: { id: true } } } } } });
    await audit({ actorId: user.id, action: "UPDATE", entity: "PerformanceReview", entityId: r.id, after: { rating, complete: input.complete } });
    if (input.complete && r.employee.user) await notify([r.employee.user.id], { kind: "hr.review", title: `Your ${r.cycle} review is complete`, href: "/me/review" });
    revalidatePath("/admin/hr/performance");
    return { ok: true, message: input.complete ? "Review completed." : "Review saved." };
  } catch (e) {
    return fail(e, "Couldn't save the review.");
  }
}

export async function saveSelfReviewAction(reviewId: string, text: string): Promise<PeopleResult> {
  const { user } = await requirePermission();
  const r = await db.performanceReview.findUnique({ where: { id: id.parse(reviewId) } });
  if (!r || r.employeeId !== user.employeeId) return { ok: false, error: "Review not found." };
  if (r.completedAt) return { ok: false, error: "This review is already complete." };
  await db.performanceReview.update({ where: { id: r.id }, data: { selfReview: text.slice(0, 5000) } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "PerformanceReview", entityId: r.id, after: { selfReview: "updated" } });
  revalidatePath("/me/review");
  return { ok: true, message: "Self-review saved. HR will see it." };
}

// ── Training and certificates ───────────────────────────────────────────────

export async function addTrainingAction(fd: FormData): Promise<PeopleResult> {
  const { user } = await requirePermission("hr.manage");
  try {
    const v = z.object({ employeeId: id, certification: z.string().min(3).max(40), title: z.string().trim().min(2, "Give the training a title.").max(160), issuedOn: ymd, expiresOn: z.union([z.literal(""), ymd]).optional() }).parse(Object.fromEntries(fd));
    const f = fd.get("file");
    const upload = f instanceof File && f.size ? await saveUpload(f, { ownerId: user.id, folder: `training/${v.employeeId}`, sensitivity: "NORMAL" }) : null;
    const t = await db.trainingRecord.create({ data: { employeeId: v.employeeId, certification: v.certification, title: v.title, issuedOn: day(v.issuedOn), expiresOn: v.expiresOn ? day(v.expiresOn) : null, uploadId: upload?.id ?? null } });
    await audit({ actorId: user.id, action: "CREATE", entity: "TrainingRecord", entityId: t.id, after: t });
    revalidatePath("/admin/hr/training");
    return { ok: true, message: "Certificate recorded." };
  } catch (e) {
    return fail(e, "Couldn't save the certificate.");
  }
}

export async function deleteTrainingAction(recordId: string): Promise<PeopleResult> {
  const { user } = await requirePermission("hr.manage");
  const t = await db.trainingRecord.delete({ where: { id: id.parse(recordId) } });
  await audit({ actorId: user.id, action: "DELETE", entity: "TrainingRecord", entityId: t.id, before: t });
  revalidatePath("/admin/hr/training");
  return { ok: true, message: "Removed." };
}

export async function setJobCertificationsAction(jobId: string, certs: string[]): Promise<PeopleResult> {
  const { user } = await requirePermission("ops.manage");
  const list = z.array(z.string().min(3).max(40)).max(10).parse([...new Set(certs)]);
  await db.jobOrder.update({ where: { id: id.parse(jobId) }, data: { requiredCertifications: list } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "JobOrder", entityId: jobId, after: { requiredCertifications: list } });
  revalidatePath(`/engineering/jobs/${jobId}`);
  return { ok: true, message: list.length ? "Required certificates saved; crew is checked on assignment." : "No certificates required." };
}

// ── Incidents and near misses (anyone can report) ───────────────────────────

export async function reportIncidentAction(fd: FormData): Promise<PeopleResult> {
  const { user } = await requirePermission();
  try {
    const v = z.object({ kind: z.enum(["INCIDENT", "NEAR_MISS"]), occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "When did it happen?"), jobOrderId: z.string().optional(), description: z.string().trim().min(10, "Describe what happened (at least a sentence).").max(4000), actions: z.string().max(2000).optional() }).parse(Object.fromEntries(fd));
    if (v.jobOrderId && user.employeeId && !user.permissions.has("ops.view")) {
      const onCrew = await db.jobAssignment.findFirst({ where: { jobOrderId: v.jobOrderId, employeeId: user.employeeId } });
      if (!onCrew) return { ok: false, error: "Pick one of your jobs." };
    }
    const photos: Array<{ uploadId: string }> = [];
    for (const f of fd.getAll("photos")) if (f instanceof File && f.size) photos.push({ uploadId: (await saveUpload(f, { ownerId: user.id, folder: "incidents", sensitivity: "CONFIDENTIAL" })).id });
    const r = await db.incidentReport.create({ data: { employeeId: user.employeeId, jobOrderId: v.jobOrderId || null, kind: v.kind, occurredAt: new Date(`${v.occurredAt}:00+08:00`), description: v.description, actions: v.actions || null, photos: photos as never } });
    await audit({ actorId: user.id, action: "CREATE", entity: "IncidentReport", entityId: r.id, after: { kind: r.kind } });
    const safety = (await db.user.findMany({ where: { isActive: true, role: { permissions: { some: { permissionKey: "safety.view" } } } }, select: { id: true } })).map((u) => u.id);
    await notify(safety.length ? safety : await usersWithRoles(["ADMIN"]), { kind: "safety.incident", title: `${v.kind === "INCIDENT" ? "Incident" : "Near miss"} reported by ${user.name ?? "an employee"}`, body: v.description.slice(0, 160), href: "/admin/hr/safety", email: v.kind === "INCIDENT" });
    revalidatePath("/admin/hr/safety");
    return { ok: true, message: "Report sent. Thank you for keeping the crew safe." };
  } catch (e) {
    return fail(e, "Couldn't send the report.");
  }
}

// ── Assets and PPE ──────────────────────────────────────────────────────────

export async function addAssetAction(fd: FormData): Promise<PeopleResult> {
  const { user } = await requirePermission("hr.manage");
  try {
    const v = z.object({ tag: z.string().trim().min(2, "Give it a tag.").max(40), name: z.string().trim().min(2).max(120), category: z.enum(["PPE", "TOOL", "PHONE", "UNIFORM", "LAPTOP", "VEHICLE", "OTHER"]), serialNo: z.string().max(80).optional(), cost: z.string().optional() }).parse(Object.fromEntries(fd));
    if (await db.asset.findUnique({ where: { tag: v.tag } })) return { ok: false, error: "That tag is already used." };
    const a = await db.asset.create({ data: { tag: v.tag, name: v.name, category: v.category, serialNo: v.serialNo || null, costCentavos: v.cost ? pesosToCentavos(v.cost) : null } });
    await audit({ actorId: user.id, action: "CREATE", entity: "Asset", entityId: a.id, after: a });
    revalidatePath("/admin/hr/assets");
    return { ok: true, message: "Asset added." };
  } catch (e) {
    return fail(e, "Couldn't add the asset.");
  }
}

export async function issueAssetAction(assetId: string, employeeId: string, onDay?: string): Promise<PeopleResult> {
  const { user } = await requirePermission("hr.manage");
  const out = await db.assetAssignment.findFirst({ where: { assetId: id.parse(assetId), returnedOn: null } });
  if (out) return { ok: false, error: "It's still issued to someone; record the return first." };
  const a = await db.assetAssignment.create({ data: { assetId, employeeId: id.parse(employeeId), issuedOn: day(onDay && isYmd(onDay) ? onDay : toManilaYmd()) } });
  await audit({ actorId: user.id, action: "CREATE", entity: "AssetAssignment", entityId: a.id, after: a });
  revalidatePath("/admin/hr/assets");
  return { ok: true, message: "Issued." };
}

export async function returnAssetAction(assignmentId: string, condition: string): Promise<PeopleResult> {
  const { user } = await requirePermission("hr.manage");
  const a = await db.assetAssignment.update({ where: { id: id.parse(assignmentId) }, data: { returnedOn: day(toManilaYmd()), condition: condition.slice(0, 200) || "Good" }, include: { asset: true } });
  // Tick the matching offboarding task, if any
  await db.offboardingTask.updateMany({ where: { employeeId: a.employeeId, title: `Return ${a.asset.name} (${a.asset.tag})`, doneAt: null }, data: { doneAt: new Date() } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "AssetAssignment", entityId: a.id, after: { returned: true, condition: a.condition } });
  revalidatePath("/admin/hr/assets");
  return { ok: true, message: "Return recorded." };
}
