import "server-only";

import { certLabel, missingCertifications } from "@/modules/people/kpi";

import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { addDays, eachDay, toManilaYmd, type Ymd } from "@/lib/dates";
import { saveGenerated } from "@/lib/uploads";
import { notify } from "@/lib/notify";
import { setLeadStatus } from "@/modules/crm/website";
import { createInvoice } from "@/modules/accounting/service";
import type { Prisma } from "@/generated/prisma/client";

import { crewConflicts, discountNeedsApproval, jobCosting, lineTotal, quotationNumber, quotationTotals, warrantyEnd, yearNumber } from "./calc";
import { renderQuotationPdf } from "./pdf";
import { TX, issue, lowStockAlert, num } from "./stock";

export class OpsError extends Error {}

const date = (d: Ymd) => new Date(`${d}T00:00:00Z`);
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

async function setting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.setting.findUnique({ where: { key } });
  return (row?.value as T | undefined) ?? fallback;
}

// ── Inspections ─────────────────────────────────────────────────────────────

export async function nextInspectionNumber(tx: Prisma.TransactionClient | typeof db = db) {
  const y = toManilaYmd().slice(0, 4);
  const n = await tx.siteInspection.count({ where: { number: { startsWith: `INS-${y}-` } } });
  return yearNumber("INS", y, n + 1);
}

/** Keep the calendar event in step with the inspection schedule. */
export async function syncInspectionEvent(inspectionId: string, actorId: string | null) {
  const i = await db.siteInspection.findUniqueOrThrow({ where: { id: inspectionId }, include: { customer: { select: { name: true } } } });
  const ev = await db.calendarEvent.findFirst({ where: { sourceType: "SiteInspection", sourceId: i.id } });
  if (!i.scheduledAt || i.status === "CANCELLED") {
    if (ev) await db.calendarEvent.delete({ where: { id: ev.id } });
    return;
  }
  const data = {
    title: `Inspection${i.status === "TENTATIVE" ? " (tentative)" : ""}: ${i.customer.name}`,
    description: `${i.number} · ${i.address}`,
    start: i.scheduledAt,
    end: new Date(i.scheduledAt.getTime() + 2 * 3600_000),
    type: "INSPECTION" as const,
    tentative: i.status === "TENTATIVE",
    visibility: "ROLES" as const,
    roleKeys: ["ENGINEERING", "ADMIN"],
    location: i.address,
    attendeeIds: i.engineerId ? [i.engineerId] : [],
    sourceType: "SiteInspection",
    sourceId: i.id,
  };
  if (ev) await db.calendarEvent.update({ where: { id: ev.id }, data });
  else await db.calendarEvent.create({ data: { ...data, createdById: actorId } });
}

// ── Quotations ──────────────────────────────────────────────────────────────

export interface QuoteLineInput {
  kind: "PRODUCT" | "SERVICE";
  productVariantId?: string | null;
  description: string;
  colorName?: string | null;
  unit: string;
  quantity: number;
  unitPriceCentavos: number;
  priceOverrideReason?: string | null;
}

export interface QuoteInput {
  customerId: string;
  leadId?: string | null;
  inspectionId?: string | null;
  issueDate: Ymd;
  validUntil: Ymd;
  vatMode: "INCLUSIVE" | "EXCLUSIVE";
  discountCentavos: number;
  terms?: string | null;
  notes?: string | null;
  lines: QuoteLineInput[];
}

/** Lines priced off the website must carry a reason when the price differs. */
async function priceLines(lines: QuoteLineInput[]) {
  const ids = lines.map((l) => l.productVariantId).filter((x): x is string => Boolean(x));
  const variants = new Map((await db.productVariant.findMany({ where: { id: { in: ids } } })).map((v) => [v.id, v]));
  return lines.map((l, i) => {
    const v = l.productVariantId ? variants.get(l.productVariantId) : null;
    if (l.kind === "PRODUCT" && v && v.priceCentavos !== null && v.priceCentavos !== l.unitPriceCentavos && !l.priceOverrideReason?.trim()) {
      throw new OpsError(`Line ${i + 1}: the price differs from the website's; give a reason.`);
    }
    if (l.quantity <= 0) throw new OpsError(`Line ${i + 1}: enter a quantity.`);
    return { ...l, sku: v?.sku ?? null, lineTotalCentavos: lineTotal(l.quantity, l.unitPriceCentavos), sortOrder: i };
  });
}

export async function createQuotation(input: QuoteInput, actorId: string, opts: { canApproveDiscount: boolean }) {
  if (!input.lines.length) throw new OpsError("Add at least one line.");
  const priced = await priceLines(input.lines);
  const vatRateBps = await setting<number>("crm.vatRateBps", 1200);
  const t = quotationTotals(priced.map((l) => l.lineTotalCentavos), input.discountCentavos, { mode: input.vatMode, rateBps: vatRateBps });
  const needs = discountNeedsApproval(t.discountCentavos, t.subtotalCentavos, await setting<number>("crm.discountApprovalBps", 1000));
  if (needs && !opts.canApproveDiscount) throw new OpsError("Discounts above the limit need Admin approval. Save without the discount or ask Admin.");
  const ymd = input.issueDate;
  const seq = (await db.quotation.count({ where: { number: { startsWith: `QTN-${ymd.replace(/-/g, "")}-` }, revision: 0 } })) + 1;
  const number = quotationNumber(ymd, seq);
  const q = await db.quotation.create({
    data: {
      number,
      baseNumber: number,
      customerId: input.customerId,
      leadId: input.leadId ?? null,
      inspectionId: input.inspectionId ?? null,
      issueDate: date(input.issueDate),
      validUntil: date(input.validUntil),
      vatMode: input.vatMode,
      vatRateBps,
      subtotalCentavos: t.subtotalCentavos,
      discountCentavos: t.discountCentavos,
      discountApprovedById: needs ? actorId : null,
      vatCentavos: t.vatCentavos,
      totalCentavos: t.totalCentavos,
      terms: input.terms ?? null,
      notes: input.notes ?? null,
      preparedById: actorId,
      lines: { create: priced.map((l) => ({ kind: l.kind, productVariantId: l.productVariantId ?? null, sku: l.sku, description: l.description, colorName: l.colorName ?? null, unit: l.unit, quantity: l.quantity, unitPriceCentavos: l.unitPriceCentavos, priceOverrideReason: l.priceOverrideReason ?? null, lineTotalCentavos: l.lineTotalCentavos, sortOrder: l.sortOrder })) },
    },
  });
  await audit({ actorId, action: "CREATE", entity: "Quotation", entityId: q.id, after: { number, total: t.totalCentavos, lines: priced.length } });
  if (input.leadId) {
    const lead = await db.lead.findUnique({ where: { id: input.leadId } });
    if (lead && ["NEW", "CONTACTED", "QUALIFIED"].includes(lead.status)) await setLeadStatus(lead.id, "QUOTED", { valueCentavos: t.totalCentavos }, actorId);
  }
  return q;
}

/** A revision copies the quotation as …-R<n> (the old one stays for history). */
export async function reviseQuotation(quotationId: string, input: QuoteInput, actorId: string, opts: { canApproveDiscount: boolean }) {
  const old = await db.quotation.findUniqueOrThrow({ where: { id: quotationId } });
  const rev = (await db.quotation.count({ where: { baseNumber: old.baseNumber } })) ;
  const created = await createQuotation({ ...input, customerId: old.customerId, leadId: old.leadId, inspectionId: old.inspectionId }, actorId, opts);
  const q = await db.quotation.update({ where: { id: created.id }, data: { number: `${old.baseNumber}-R${rev}`, baseNumber: old.baseNumber, revision: rev } });
  if (old.status === "DRAFT" || old.status === "SENT") await db.quotation.update({ where: { id: old.id }, data: { status: "EXPIRED" } });
  await audit({ actorId, action: "UPDATE", entity: "Quotation", entityId: old.id, after: { revisedAs: q.number } });
  return q;
}

export async function quotationPdf(quotationId: string, actorId: string | null) {
  const q = await db.quotation.findUniqueOrThrow({ where: { id: quotationId }, include: { lines: { orderBy: { sortOrder: "asc" } }, customer: true, lead: true, inspection: true } });
  const preparer = q.preparedById ? await db.user.findUnique({ where: { id: q.preparedById }, select: { name: true } }) : null;
  const pdf = await renderQuotationPdf({
    number: q.number,
    issueDate: q.issueDate,
    validUntil: q.validUntil,
    customer: { name: q.customer.name, company: q.customer.company, address: q.customer.address, phone: q.customer.phones[0], email: q.customer.emails[0] },
    project: q.inspection?.address ?? q.lead?.projectAddress ?? null,
    lines: q.lines.map((l) => ({ description: l.description, colorName: l.colorName, quantity: num(l.quantity), unit: l.unit, unitPriceCentavos: l.unitPriceCentavos, lineTotalCentavos: l.lineTotalCentavos })),
    subtotalCentavos: q.subtotalCentavos,
    discountCentavos: q.discountCentavos,
    vatMode: q.vatMode,
    vatRateBps: q.vatRateBps,
    vatCentavos: q.vatCentavos,
    totalCentavos: q.totalCentavos,
    terms: q.terms,
    notes: q.notes,
    preparedBy: preparer?.name ?? null,
  });
  const up = await saveGenerated(pdf, { name: `Quotation ${q.number}.pdf`, mime: "application/pdf", ownerId: actorId, folder: `quotations/${q.customerId}` });
  await db.quotation.update({ where: { id: q.id }, data: { pdfUploadId: up.id } });
  return up.id;
}

/** Mark sent; when the lead has a conversation, the PDF link goes there as a note for the agent to forward. */
export async function markQuotationSent(quotationId: string, actorId: string) {
  const q = await db.quotation.findUniqueOrThrow({ where: { id: quotationId } });
  if (q.status !== "DRAFT") throw new OpsError("Only a draft can be sent.");
  const uploadId = await quotationPdf(q.id, actorId);
  await db.quotation.update({ where: { id: q.id }, data: { status: "SENT", sentAt: new Date() } });
  const conv = q.leadId ? await db.conversation.findFirst({ where: { leadId: q.leadId }, orderBy: { lastMessageAt: "desc" } }) : null;
  if (conv) {
    await db.message.create({ data: { conversationId: conv.id, direction: "OUT", channel: conv.channel, isInternalNote: true, body: `Quotation ${q.number} ready to send to the customer.`, attachments: [{ name: `Quotation ${q.number}.pdf`, uploadId, mimeType: "application/pdf" }], sentById: actorId } });
  }
  await audit({ actorId, action: "UPDATE", entity: "Quotation", entityId: q.id, before: { status: "DRAFT" }, after: { status: "SENT" } });
  await (await import("@/modules/automations/engine")).fireAndForget("quotation.sent", q.id);
  return { uploadId, conversationId: conv?.id ?? null };
}

/** Accepted → lead WON (and the website hears it); rejected → back in the pipeline as lost. */
export async function decideQuotation(quotationId: string, decision: "ACCEPTED" | "REJECTED", actorId: string, reason?: string) {
  const q = await db.quotation.findUniqueOrThrow({ where: { id: quotationId } });
  if (q.status !== "SENT" && q.status !== "DRAFT") throw new OpsError(`This quotation is already ${q.status.toLowerCase()}.`);
  await db.quotation.update({ where: { id: q.id }, data: { status: decision, decidedAt: new Date() } });
  await audit({ actorId, action: decision === "ACCEPTED" ? "APPROVE" : "REJECT", entity: "Quotation", entityId: q.id, before: { status: q.status }, after: { status: decision, reason } });
  if (q.leadId) {
    if (decision === "ACCEPTED") await setLeadStatus(q.leadId, "WON", { valueCentavos: q.totalCentavos }, actorId);
    else await setLeadStatus(q.leadId, "LOST", { lostReason: reason || "Quotation rejected" }, actorId);
  }
}

/** Quotations past their validity become EXPIRED (daily job). */
export async function expireQuotations() {
  const r = await db.quotation.updateMany({ where: { status: { in: ["DRAFT", "SENT"] }, validUntil: { lt: date(toManilaYmd()) } }, data: { status: "EXPIRED" } });
  return r.count;
}

// ── Job orders ──────────────────────────────────────────────────────────────

export async function createJobOrder(input: { customerId: string; quotationId?: string | null; title: string; siteAddress: string; scope: string; startDate?: Ymd | null; endDate?: Ymd | null; contractCentavos?: number | null }, actorId: string) {
  const y = (input.startDate ?? toManilaYmd()).slice(0, 4);
  const n = await db.jobOrder.count({ where: { number: { startsWith: `JO-${y}-` } } });
  let planned: Array<{ sku: string | null; description: string; qty: number; unit: string }> | undefined;
  let contract = input.contractCentavos ?? null;
  if (input.quotationId) {
    const q = await db.quotation.findUniqueOrThrow({ where: { id: input.quotationId }, include: { lines: true } });
    planned = q.lines.filter((l) => l.kind === "PRODUCT").map((l) => ({ sku: l.sku, description: l.description, qty: num(l.quantity), unit: l.unit }));
    contract ??= q.totalCentavos;
  }
  const job = await db.jobOrder.create({
    data: {
      number: yearNumber("JO", y, n + 1),
      customerId: input.customerId,
      quotationId: input.quotationId ?? null,
      title: input.title,
      siteAddress: input.siteAddress,
      scope: input.scope,
      startDate: input.startDate ? date(input.startDate) : null,
      endDate: input.endDate ? date(input.endDate) : null,
      contractCentavos: contract,
      plannedMaterials: planned ?? undefined,
    },
  });
  await audit({ actorId, action: "CREATE", entity: "JobOrder", entityId: job.id, after: job });
  await syncJobEvent(job.id, actorId);
  return job;
}

export async function syncJobEvent(jobId: string, actorId: string | null) {
  const j = await db.jobOrder.findUniqueOrThrow({ where: { id: jobId }, include: { crew: { include: { employee: { select: { user: { select: { id: true } } } } } } } });
  const ev = await db.calendarEvent.findFirst({ where: { sourceType: "JobOrder", sourceId: j.id } });
  if (!j.startDate || j.status === "CANCELLED") {
    if (ev) await db.calendarEvent.delete({ where: { id: ev.id } });
    return;
  }
  const data = {
    title: `${j.number}: ${j.title}`,
    description: j.scope.slice(0, 500),
    start: j.startDate,
    end: j.endDate ?? j.startDate,
    allDay: true,
    type: "JOB" as const,
    visibility: "ROLES" as const,
    roleKeys: ["ENGINEERING", "ADMIN"],
    location: j.siteAddress,
    attendeeIds: j.crew.map((c) => c.employee.user?.id).filter((x): x is string => Boolean(x)),
    sourceType: "JobOrder",
    sourceId: j.id,
  };
  if (ev) await db.calendarEvent.update({ where: { id: ev.id }, data });
  else await db.calendarEvent.create({ data: { ...data, createdById: actorId } });
}

/** Warnings for a proposed crew: approved leave or another job on overlapping days. */
export async function checkCrew(jobId: string, employeeIds: string[]) {
  const j = await db.jobOrder.findUniqueOrThrow({ where: { id: jobId } });
  if (!j.startDate) return [];
  const window = { start: ymdOf(j.startDate), end: ymdOf(j.endDate ?? j.startDate) };
  const emps = await db.employee.findMany({
    where: { id: { in: employeeIds } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      leaveRequests: { where: { status: "APPROVED", startDate: { lte: date(window.end) }, endDate: { gte: date(window.start) } }, select: { startDate: true, endDate: true } },
      jobAssignments: { where: { jobOrderId: { not: jobId }, jobOrder: { status: { in: ["PLANNED", "ONGOING"] }, startDate: { not: null } } }, select: { jobOrder: { select: { number: true, startDate: true, endDate: true } } } },
    },
  });
  return crewConflicts(
    window,
    emps.map((e) => ({
      employeeId: e.id,
      name: `${e.firstName} ${e.lastName}`,
      leaves: e.leaveRequests.map((l) => ({ start: ymdOf(l.startDate), end: ymdOf(l.endDate) })),
      jobs: e.jobAssignments.map((a) => ({ number: a.jobOrder.number, start: ymdOf(a.jobOrder.startDate!), end: ymdOf(a.jobOrder.endDate ?? a.jobOrder.startDate!) })),
    })),
  );
}

export async function setCrew(jobId: string, crew: Array<{ employeeId: string; role: "LEAD" | "APPLICATOR" | "HELPER" }>, actorId: string) {
  // Stage 13: everyone on the crew must hold the job's required certificates (valid on the start day)
  const job = await db.jobOrder.findUniqueOrThrow({ where: { id: jobId }, select: { requiredCertifications: true, startDate: true } });
  if (job.requiredCertifications.length && crew.length) {
    const onDay = job.startDate ?? new Date(`${toManilaYmd()}T00:00:00Z`);
    const people = await db.employee.findMany({ where: { id: { in: crew.map((c) => c.employeeId) } }, select: { firstName: true, lastName: true, trainingRecords: { select: { certification: true, expiresOn: true } } } });
    const lacking = people
      .map((p) => ({ name: `${p.firstName} ${p.lastName}`, missing: missingCertifications(job.requiredCertifications, p.trainingRecords, onDay) }))
      .filter((p) => p.missing.length);
    if (lacking.length) throw new OpsError(`Can't assign: ${lacking.map((p) => `${p.name} lacks ${p.missing.map(certLabel).join(", ")}`).join("; ")}.`);
  }
  const warnings = await checkCrew(jobId, crew.map((c) => c.employeeId));
  await db.$transaction(async (tx) => {
    await tx.jobAssignment.deleteMany({ where: { jobOrderId: jobId, employeeId: { notIn: crew.map((c) => c.employeeId) } } });
    for (const c of crew) await tx.jobAssignment.upsert({ where: { jobOrderId_employeeId: { jobOrderId: jobId, employeeId: c.employeeId } }, create: { jobOrderId: jobId, employeeId: c.employeeId, role: c.role }, update: { role: c.role } });
    await audit({ actorId, action: "UPDATE", entity: "JobOrder.crew", entityId: jobId, after: { crew, warnings } }, tx);
  }, TX);
  await syncJobEvent(jobId, actorId);
  const users = await db.user.findMany({ where: { employeeId: { in: crew.map((c) => c.employeeId) } }, select: { id: true } });
  const j = await db.jobOrder.findUniqueOrThrow({ where: { id: jobId } });
  await notify(users.map((u) => u.id), { title: `You're on ${j.number}`, body: `${j.title} · ${j.siteAddress}`, href: `/me/jobs/${j.id}`, kind: "job.assigned" }).catch(() => 0);
  return warnings;
}

export async function setJobStatus(jobId: string, status: "PLANNED" | "ONGOING" | "ON_HOLD" | "DONE" | "CANCELLED", actorId: string) {
  const before = await db.jobOrder.findUniqueOrThrow({ where: { id: jobId } });
  await db.jobOrder.update({ where: { id: jobId }, data: { status, ...(status === "DONE" ? { completedAt: new Date(), progressPct: 100 } : {}) } });
  await audit({ actorId, action: "UPDATE", entity: "JobOrder", entityId: jobId, before: { status: before.status }, after: { status } });
  await syncJobEvent(jobId, actorId);
}

/** Daily field report from the applicator's phone; materials used are issued from the truck/site stock. */
export async function addDailyReport(
  input: { jobOrderId: string; date: Ymd; progressPct: number; sqmDone: Array<{ coat: number; sqm: number }>; materials: Array<{ stockItemId: string; qty: number }>; weather?: string | null; issues?: string | null; photos?: Array<{ uploadId: string; caption?: string; kind: "BEFORE" | "AFTER" | "PROGRESS" }> },
  actorId: string,
) {
  const job = await db.jobOrder.findUniqueOrThrow({ where: { id: input.jobOrderId } });
  if (job.status === "DONE" || job.status === "CANCELLED") throw new OpsError("This job is closed.");
  const r = await db.$transaction(async (tx) => {
    const rep = await tx.jobDailyReport.upsert({
      where: { jobOrderId_date_reportedById: { jobOrderId: job.id, date: date(input.date), reportedById: actorId } },
      create: { jobOrderId: job.id, date: date(input.date), reportedById: actorId, progressPct: input.progressPct, sqmDone: input.sqmDone, materialsUsed: input.materials, weather: input.weather ?? null, issues: input.issues ?? null, photos: input.photos ?? [] },
      update: { progressPct: input.progressPct, sqmDone: input.sqmDone, materialsUsed: input.materials, weather: input.weather ?? null, issues: input.issues ?? null, photos: input.photos ?? [] },
    });
    for (const m of input.materials) if (m.qty > 0) await issue(tx, { stockItemId: m.stockItemId, qty: m.qty, warehouse: "TRUCK", type: "ISSUE", jobOrderId: job.id, ref: job.number, reason: `Used on ${job.number} (${input.date})` }, actorId);
    await tx.jobOrder.update({ where: { id: job.id }, data: { progressPct: Math.max(job.progressPct, input.progressPct), ...(job.status === "PLANNED" ? { status: "ONGOING" } : {}) } });
    await audit({ actorId, action: "CREATE", entity: "JobDailyReport", entityId: rep.id, after: rep }, tx);
    return rep;
  }, TX);
  await lowStockAlert(input.materials.map((m) => m.stockItemId));
  if (input.issues?.trim()) {
    const leads = await db.user.findMany({ where: { roleKey: "ENGINEERING", isActive: true }, select: { id: true } });
    await notify(leads.map((u) => u.id), { title: `Site issue on ${job.number}`, body: input.issues.slice(0, 140), href: `/engineering/jobs/${job.id}`, kind: "JOB" }).catch(() => 0);
  }
  return r;
}

/** Materials at FIFO cost + crew hours × hourly rate (from timesheets on job days) + other costs vs contract. */
export async function jobCostSummary(jobId: string) {
  const j = await db.jobOrder.findUniqueOrThrow({
    where: { id: jobId },
    include: {
      stockMovements: { where: { type: "ISSUE" } },
      costs: true,
      crew: { include: { employee: { select: { id: true, firstName: true, lastName: true, payProfile: true } } } },
    },
  });
  const materials = j.stockMovements.reduce((s, m) => s + m.totalCostCentavos, 0);
  const other = j.costs.reduce((s, c) => s + c.amountCentavos, 0);
  const labor: Array<{ name: string; hours: number; hourlyRateCentavos: number }> = [];
  if (j.startDate) {
    const end = j.completedAt ? ymdOf(j.completedAt) : ymdOf(j.endDate ?? new Date());
    const days = eachDay(ymdOf(j.startDate), end < ymdOf(j.startDate) ? ymdOf(j.startDate) : end);
    for (const c of j.crew) {
      const sheets = await db.timesheet.findMany({ where: { employeeId: c.employeeId, date: { in: days.map(date) } } });
      const hours = sheets.reduce((s, t) => s + num(t.hoursRegular) + num(t.hoursOT), 0);
      const p = c.employee.payProfile;
      const rate = p?.hourlyRateExact != null ? Math.round(Number(p.hourlyRateExact) * 100) : (p?.hourlyRateCentavos ?? (p?.monthlySalaryCentavos ? Math.round((p.monthlySalaryCentavos * 12) / 261 / 8) : 0));
      labor.push({ name: `${c.employee.firstName} ${c.employee.lastName}`, hours, hourlyRateCentavos: rate });
    }
  }
  return { ...jobCosting({ materialsCentavos: materials, labor, otherCentavos: other, contractCentavos: j.contractCentavos }), labor };
}

/** Completion: client sign-off, warranty with a reminder before it ends, optional invoice. */
export async function completeJob(jobId: string, input: { warrantyYears: number; terms?: string | null; signOffUploadId?: string | null; invoice?: boolean }, actorId: string) {
  const j = await db.jobOrder.findUniqueOrThrow({ where: { id: jobId } });
  const start = toManilaYmd();
  const end = warrantyEnd(start, input.warrantyYears);
  await db.$transaction(async (tx) => {
    await tx.jobOrder.update({ where: { id: jobId }, data: { status: "DONE", completedAt: new Date(), progressPct: 100, clientSignOffUploadId: input.signOffUploadId ?? null } });
    if (input.warrantyYears > 0) {
      await tx.warranty.upsert({ where: { jobOrderId: jobId }, create: { jobOrderId: jobId, startDate: date(start), years: input.warrantyYears, endDate: date(end), terms: input.terms ?? null }, update: { startDate: date(start), years: input.warrantyYears, endDate: date(end), terms: input.terms ?? null } });
      const remind = addDays(end, -60);
      await tx.calendarEvent.create({
        data: { title: `Warranty ends soon: ${j.number}`, description: `Warranty for ${j.title} ends ${end}. Offer a re-coating.`, start: date(remind), end: date(remind), allDay: true, type: "DEADLINE", visibility: "ROLES", roleKeys: ["ENGINEERING"], sourceType: "Warranty", sourceId: jobId, createdById: actorId },
      });
    }
    await audit({ actorId, action: "UPDATE", entity: "JobOrder", entityId: jobId, before: { status: j.status }, after: { status: "DONE", warrantyYears: input.warrantyYears } }, tx);
  }, TX);
  await syncJobEvent(jobId, actorId);
  if (input.invoice && j.contractCentavos) {
    const vatRateBps = await setting<number>("crm.vatRateBps", 1200);
    const net = Math.round((j.contractCentavos * 10_000) / (10_000 + vatRateBps));
    await createInvoice({ customerId: j.customerId, date: start, dueDate: addDays(start, 30), subtotal: net, vat: j.contractCentavos - net, memo: `${j.number}: ${j.title}`, jobOrderId: j.id }, actorId);
  }
  await (await import("@/modules/automations/engine")).fireAndForget("job.completed", j.id);
}

