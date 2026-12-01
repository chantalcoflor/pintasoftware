"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { notify, usersWithRoles } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { requestMeta } from "@/lib/request";
import { saveUpload, UploadError } from "@/lib/uploads";

export interface RecResult {
  ok: boolean;
  error?: string;
  message?: string;
  id?: string;
}

const STAGES = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "HIRED", "REJECTED"] as const;
const id = z.string().min(5).max(40);
const refresh = (openingId?: string) => {
  revalidatePath("/admin/hr/recruitment");
  if (openingId) revalidatePath(`/admin/hr/recruitment/${openingId}`);
};

export async function saveOpeningAction(input: { id?: string; title: string; departmentId?: string; description?: string; isOpen?: boolean }): Promise<RecResult> {
  const { user } = await requirePermission("recruitment.manage");
  const v = z.object({ id: id.optional(), title: z.string().trim().min(3, "Give the position a title.").max(120), departmentId: z.string().optional(), description: z.string().max(5000).optional(), isOpen: z.boolean().optional() }).safeParse(input);
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message };
  const data = { title: v.data.title, departmentId: v.data.departmentId || null, description: v.data.description || null, ...(v.data.isOpen === undefined ? {} : { isOpen: v.data.isOpen }) };
  const o = v.data.id ? await db.jobOpening.update({ where: { id: v.data.id }, data }) : await db.jobOpening.create({ data });
  await audit({ actorId: user.id, action: v.data.id ? "UPDATE" : "CREATE", entity: "JobOpening", entityId: o.id, after: o });
  refresh(o.id);
  return { ok: true, message: v.data.id ? "Opening saved." : "Opening posted.", id: o.id };
}

const applicantSchema = z.object({
  jobOpeningId: id,
  name: z.string().trim().min(2, "Enter the applicant's name.").max(120),
  email: z.union([z.literal(""), z.email("Check the e-mail address.")]).optional(),
  phone: z.string().trim().max(30).optional(),
  notes: z.string().max(3000).optional(),
});

async function attachResume(fd: FormData, ownerId: string | null) {
  const f = fd.get("resume");
  if (!(f instanceof File) || f.size === 0) return null;
  return (await saveUpload(f, { ownerId, folder: "recruitment", sensitivity: "CONFIDENTIAL" })).id;
}

/** HR adds an applicant (walk-in, referral, e-mailed CV). */
export async function addApplicantAction(fd: FormData): Promise<RecResult> {
  const { user } = await requirePermission("recruitment.manage");
  const v = applicantSchema.safeParse(Object.fromEntries(fd));
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message };
  try {
    const resumeUploadId = await attachResume(fd, user.id);
    const a = await db.applicant.create({ data: { ...v.data, email: v.data.email || null, phone: v.data.phone || null, notes: v.data.notes || null, resumeUploadId } });
    await audit({ actorId: user.id, action: "CREATE", entity: "Applicant", entityId: a.id, after: { name: a.name, jobOpeningId: a.jobOpeningId } });
    refresh(a.jobOpeningId);
    return { ok: true, message: "Applicant added.", id: a.id };
  } catch (e) {
    return { ok: false, error: e instanceof UploadError ? e.message : "Couldn't add the applicant." };
  }
}

/** Public careers form (no sign-in). Rate-limited per IP; only open positions; consent required. */
export async function applyAction(fd: FormData): Promise<RecResult> {
  const { ip } = await requestMeta();
  if (!(await rateLimit(`apply:${ip ?? "unknown"}`, 5, 60 * 60_000))) return { ok: false, error: "Too many applications from this connection. Try again later." };
  if (fd.get("website")) return { ok: true, message: "Thank you! We received your application." }; // honeypot
  if (fd.get("consent") !== "on") return { ok: false, error: "Please agree to the privacy notice so we can process your application." };
  const v = applicantSchema.safeParse(Object.fromEntries(fd));
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message };
  if (!v.data.email && !v.data.phone) return { ok: false, error: "Give an e-mail address or a mobile number so we can contact you." };
  const opening = await db.jobOpening.findUnique({ where: { id: v.data.jobOpeningId } });
  if (!opening?.isOpen) return { ok: false, error: "This position is no longer open." };
  try {
    const resumeUploadId = await attachResume(fd, null);
    const a = await db.applicant.create({ data: { jobOpeningId: opening.id, name: v.data.name, email: v.data.email || null, phone: v.data.phone || null, notes: v.data.notes ? `From the careers page: ${v.data.notes}` : "From the careers page.", resumeUploadId } });
    await audit({ actorId: null, action: "CREATE", entity: "Applicant", entityId: a.id, after: { jobOpeningId: opening.id, source: "careers" } });
    const hr = (await db.user.findMany({ where: { isActive: true, role: { permissions: { some: { permissionKey: "recruitment.manage" } } } }, select: { id: true } })).map((u) => u.id);
    await notify(hr.length ? hr : await usersWithRoles(["ADMIN"]), { kind: "hr.applicant", title: `New applicant: ${opening.title}`, body: a.name, href: `/admin/hr/recruitment/${opening.id}` });
    return { ok: true, message: "Thank you! We received your application and will contact you if you're shortlisted." };
  } catch (e) {
    return { ok: false, error: e instanceof UploadError ? e.message : "Couldn't send the application. Please try again." };
  }
}

export async function moveApplicantAction(applicantId: string, stage: string): Promise<RecResult> {
  const { user } = await requirePermission("recruitment.manage");
  const s = z.enum(STAGES).safeParse(stage);
  if (!s.success) return { ok: false, error: "Unknown stage." };
  if (s.data === "HIRED") return { ok: false, error: "Use “Convert to employee” to hire." };
  const before = await db.applicant.findUniqueOrThrow({ where: { id: id.parse(applicantId) } });
  const a = await db.applicant.update({ where: { id: before.id }, data: { stage: s.data } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "Applicant", entityId: a.id, before: { stage: before.stage }, after: { stage: a.stage } });
  refresh(a.jobOpeningId);
  return { ok: true, message: `Moved to ${s.data.toLowerCase()}.` };
}

/** Puts the interview on the calendar (HR only) and moves the applicant to Interview. */
export async function scheduleInterviewAction(applicantId: string, at: string, place: string): Promise<RecResult> {
  const { user } = await requirePermission("recruitment.manage");
  const when = new Date(`${at}:00+08:00`);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at) || Number.isNaN(when.getTime())) return { ok: false, error: "Pick the interview date and time." };
  const a = await db.applicant.findUniqueOrThrow({ where: { id: id.parse(applicantId) }, include: { jobOpening: true } });
  await db.calendarEvent.deleteMany({ where: { sourceType: "Applicant", sourceId: a.id } });
  await db.calendarEvent.create({
    data: { title: `Interview: ${a.name} (${a.jobOpening.title})`, start: when, end: new Date(when.getTime() + 60 * 60_000), type: "MEETING", visibility: "ROLES", roleKeys: ["ADMIN"], location: place.slice(0, 200) || null, sourceType: "Applicant", sourceId: a.id, createdById: user.id, departmentIds: [], attendeeIds: [user.id], reminders: [60] },
  });
  await db.applicant.update({ where: { id: a.id }, data: { interviewAt: when, stage: a.stage === "APPLIED" || a.stage === "SCREENING" ? "INTERVIEW" : a.stage } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "Applicant", entityId: a.id, after: { interviewAt: when } });
  refresh(a.jobOpeningId);
  return { ok: true, message: "Interview added to the calendar." };
}

export async function saveApplicantNotesAction(applicantId: string, notes: string): Promise<RecResult> {
  const { user } = await requirePermission("recruitment.manage");
  const a = await db.applicant.update({ where: { id: id.parse(applicantId) }, data: { notes: notes.slice(0, 5000) } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "Applicant", entityId: a.id, after: { notes: "updated" } });
  refresh(a.jobOpeningId);
  return { ok: true, message: "Notes saved." };
}

/** After the new-employee wizard saves: link the applicant to the 201 record. */
export async function markApplicantHiredAction(applicantId: string, employeeId: string): Promise<RecResult> {
  const { user } = await requirePermission("hr.manage");
  const a = await db.applicant.update({ where: { id: id.parse(applicantId) }, data: { stage: "HIRED", hiredEmployeeId: id.parse(employeeId) } });
  if (a.resumeUploadId) await db.employeeDocument.create({ data: { employeeId, type: "RESUME", title: "Résumé (from recruitment)", uploadId: a.resumeUploadId } }).catch(() => undefined);
  await audit({ actorId: user.id, action: "UPDATE", entity: "Applicant", entityId: a.id, after: { stage: "HIRED", employeeId } });
  refresh(a.jobOpeningId);
  return { ok: true };
}
