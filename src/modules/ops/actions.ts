"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { AuthError, can, requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { isYmd, toManilaYmd } from "@/lib/dates";
import { pesosToCentavos } from "@/lib/money";
import { saveUpload, UploadError } from "@/lib/uploads";
import { AccountingError } from "@/modules/accounting/service";
import { CrmError } from "@/modules/crm/website";

import { StockError } from "./calc";
import { ProductionError, addQc, approvePo, billPo, completeBatch, createPo, planBatch, poPdf, receivePo, rejectBatch, saveBom, setWebsiteAvailability, startBatch } from "./production";
import {
  OpsError,
  addDailyReport,
  completeJob,
  createJobOrder,
  createQuotation,
  decideQuotation,
  markQuotationSent,
  nextInspectionNumber,
  quotationPdf,
  reviseQuotation,
  setCrew,
  setJobStatus,
  syncInspectionEvent,
  type QuoteInput,
} from "./service";
import { adjust, ensureWarehouses, postCount, transfer } from "./stock";

export interface ActionResult {
  ok: boolean;
  message?: string;
  error?: string;
  id?: string;
  warnings?: string[];
}

const id = z.string().min(1).max(40);
const ymd = z.string().refine(isYmd, "Pick a date.");
const qty = z.coerce.number().positive("Enter a quantity above zero.").max(10_000_000);
const pesos = z.coerce.number().min(0).max(100_000_000);

async function wrap(fn: () => Promise<ActionResult>, fallback: string, paths: string[]): Promise<ActionResult> {
  try {
    const r = await fn();
    for (const p of paths) revalidatePath(p, "layout");
    return r;
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? fallback };
    if (e instanceof OpsError || e instanceof StockError || e instanceof ProductionError || e instanceof CrmError || e instanceof AccountingError || e instanceof AuthError || e instanceof UploadError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: fallback };
  }
}

// ── Inspections ─────────────────────────────────────────────────────────────

const inspSchema = z.object({
  customerId: id,
  leadId: z.string().max(40).optional(),
  address: z.string().trim().min(3, "Enter the site address.").max(300),
  day: ymd,
  time: z.string().regex(/^\d{2}:\d{2}$/, "Pick a time."),
  engineerId: z.string().max(40).optional(),
});

export async function createInspectionAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("ops.manage");
  return wrap(
    async () => {
      const v = inspSchema.parse(input);
      const i = await db.siteInspection.create({
        data: { number: await nextInspectionNumber(), customerId: v.customerId, leadId: v.leadId || null, address: v.address, scheduledAt: new Date(`${v.day}T${v.time}:00+08:00`), engineerId: v.engineerId || user.id, status: "SCHEDULED" },
      });
      await audit({ actorId: user.id, action: "CREATE", entity: "SiteInspection", entityId: i.id, after: i });
      await syncInspectionEvent(i.id, user.id);
      return { ok: true, message: `Inspection ${i.number} scheduled.`, id: i.id };
    },
    "Couldn't schedule the inspection.",
    ["/engineering/inspections", "/calendar"],
  );
}

const inspFormSchema = z.object({
  surfaceType: z.string().max(40).optional(),
  areaSqm: z.coerce.number().min(0).max(1_000_000).optional(),
  checklist: z.array(z.object({ item: z.string().max(80), ok: z.boolean(), note: z.string().max(300).optional() })).max(30),
  findings: z.string().max(5000).optional(),
  moistureNotes: z.string().max(2000).optional(),
  recommendation: z.string().max(5000).optional(),
  paintSystem: z.array(z.object({ productCode: z.string().max(40), role: z.string().max(30), coats: z.coerce.number().int().min(0).max(10) })).max(10),
  status: z.enum(["TENTATIVE", "SCHEDULED", "DONE", "CANCELLED"]).optional(),
  day: ymd.optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
});

export async function saveInspectionAction(inspectionId: string, input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("ops.manage");
  return wrap(
    async () => {
      const v = inspFormSchema.parse(input);
      const before = await db.siteInspection.findUniqueOrThrow({ where: { id: id.parse(inspectionId) } });
      const after = await db.siteInspection.update({
        where: { id: before.id },
        data: {
          surfaceType: v.surfaceType || null,
          areaSqm: v.areaSqm ?? null,
          checklist: v.checklist,
          findings: v.findings || null,
          moistureNotes: v.moistureNotes || null,
          recommendation: v.recommendation || null,
          paintSystem: v.paintSystem,
          ...(v.status ? { status: v.status } : {}),
          ...(v.day && v.time ? { scheduledAt: new Date(`${v.day}T${v.time}:00+08:00`) } : {}),
        },
      });
      await audit({ actorId: user.id, action: "UPDATE", entity: "SiteInspection", entityId: before.id, before, after });
      await syncInspectionEvent(before.id, user.id);
      return { ok: true, message: "Inspection saved." };
    },
    "Couldn't save the inspection.",
    ["/engineering/inspections"],
  );
}

/** Photos (with captions) and the customer's signature, both uploads. */
export async function inspectionUploadAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("ops.manage");
  return wrap(
    async () => {
      const inspId = id.parse(fd.get("inspectionId"));
      const kind = z.enum(["photo", "signature"]).parse(fd.get("kind"));
      const file = fd.get("file");
      if (!(file instanceof File)) throw new OpsError("Choose a file.");
      const up = await saveUpload(file, { ownerId: user.id, folder: `inspections/${inspId}` });
      if (!up.mime.startsWith("image/")) throw new OpsError("Use a photo (JPG or PNG).");
      const i = await db.siteInspection.findUniqueOrThrow({ where: { id: inspId } });
      if (kind === "signature") await db.siteInspection.update({ where: { id: inspId }, data: { signatureUploadId: up.id } });
      else {
        const photos = ((i.photos as Array<{ uploadId: string; caption?: string }> | null) ?? []).concat({ uploadId: up.id, caption: String(fd.get("caption") ?? "").slice(0, 200) });
        await db.siteInspection.update({ where: { id: inspId }, data: { photos } });
      }
      await audit({ actorId: user.id, action: "UPDATE", entity: "SiteInspection", entityId: inspId, after: { [kind]: up.id } });
      return { ok: true, message: kind === "signature" ? "Signature saved." : "Photo added." };
    },
    "Couldn't upload.",
    ["/engineering/inspections"],
  );
}

// ── Quotations ──────────────────────────────────────────────────────────────

const lineSchema = z.object({
  kind: z.enum(["PRODUCT", "SERVICE"]),
  productVariantId: z.string().max(40).optional().nullable(),
  description: z.string().trim().min(2, "Describe each line.").max(300),
  colorName: z.string().max(60).optional().nullable(),
  unit: z.string().trim().min(1).max(20),
  quantity: qty,
  unitPrice: pesos,
  priceOverrideReason: z.string().max(300).optional().nullable(),
});

const quoteSchema = z.object({
  customerId: id,
  leadId: z.string().max(40).optional().nullable(),
  inspectionId: z.string().max(40).optional().nullable(),
  issueDate: ymd,
  validUntil: ymd,
  vatMode: z.enum(["INCLUSIVE", "EXCLUSIVE"]),
  discount: pesos,
  terms: z.string().max(5000).optional().nullable(),
  notes: z.string().max(5000).optional().nullable(),
  lines: z.array(lineSchema).min(1, "Add at least one line.").max(100),
});

function toQuoteInput(v: z.infer<typeof quoteSchema>): QuoteInput {
  if (v.validUntil < v.issueDate) throw new OpsError("The validity date is before the issue date.");
  return {
    customerId: v.customerId,
    leadId: v.leadId || null,
    inspectionId: v.inspectionId || null,
    issueDate: v.issueDate,
    validUntil: v.validUntil,
    vatMode: v.vatMode,
    discountCentavos: pesosToCentavos(v.discount),
    terms: v.terms || null,
    notes: v.notes || null,
    lines: v.lines.map((l) => ({ ...l, unitPriceCentavos: pesosToCentavos(l.unitPrice) })),
  };
}

export async function saveQuotationAction(input: unknown, reviseOf?: string): Promise<ActionResult> {
  const { user } = await requirePermission("crm.manage");
  return wrap(
    async () => {
      const v = toQuoteInput(quoteSchema.parse(input));
      const opts = { canApproveDiscount: can(user, "crm.approveDiscount") };
      const q = reviseOf ? await reviseQuotation(id.parse(reviseOf), v, user.id, opts) : await createQuotation(v, user.id, opts);
      return { ok: true, message: `Quotation ${q.number} saved.`, id: q.id };
    },
    "Couldn't save the quotation.",
    ["/engineering/quotations", "/engineering/leads"],
  );
}

export async function sendQuotationAction(quotationId: string): Promise<ActionResult> {
  const { user } = await requirePermission("crm.manage");
  return wrap(
    async () => {
      const r = await markQuotationSent(id.parse(quotationId), user.id);
      return { ok: true, message: r.conversationId ? "Marked sent; the PDF is in the customer's conversation to forward." : "Marked sent. Download the PDF to send it.", id: r.conversationId ?? undefined };
    },
    "Couldn't send the quotation.",
    ["/engineering/quotations", "/engineering/inbox"],
  );
}

export async function decideQuotationAction(quotationId: string, decision: "ACCEPTED" | "REJECTED", reason?: string): Promise<ActionResult> {
  const { user } = await requirePermission("crm.manage");
  return wrap(
    async () => {
      await decideQuotation(id.parse(quotationId), z.enum(["ACCEPTED", "REJECTED"]).parse(decision), user.id, reason);
      return { ok: true, message: decision === "ACCEPTED" ? "Accepted; the lead is won." : "Marked rejected." };
    },
    "Couldn't update the quotation.",
    ["/engineering/quotations", "/engineering/leads"],
  );
}

export async function regenerateQuotationPdfAction(quotationId: string): Promise<ActionResult> {
  const { user } = await requirePermission("crm.view");
  return wrap(async () => ({ ok: true, id: await quotationPdf(id.parse(quotationId), user.id) }), "Couldn't create the PDF.", ["/engineering/quotations"]);
}

// ── Job orders ──────────────────────────────────────────────────────────────

const jobSchema = z.object({
  customerId: id,
  quotationId: z.string().max(40).optional().nullable(),
  title: z.string().trim().min(3, "Name the job.").max(160),
  siteAddress: z.string().trim().min(3, "Enter the site address.").max(300),
  scope: z.string().trim().min(3, "Describe the scope.").max(5000),
  startDate: ymd.optional().nullable(),
  endDate: ymd.optional().nullable(),
  contract: pesos.optional().nullable(),
});

export async function createJobAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("ops.manage");
  return wrap(
    async () => {
      const v = jobSchema.parse(input);
      if (v.startDate && v.endDate && v.endDate < v.startDate) throw new OpsError("The end date is before the start date.");
      const j = await createJobOrder({ ...v, contractCentavos: v.contract ? pesosToCentavos(v.contract) : null }, user.id);
      return { ok: true, message: `Job order ${j.number} created.`, id: j.id };
    },
    "Couldn't create the job order.",
    ["/engineering/jobs", "/calendar"],
  );
}

export async function setCrewAction(jobId: string, crew: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("ops.manage");
  return wrap(
    async () => {
      const c = z.array(z.object({ employeeId: id, role: z.enum(["LEAD", "APPLICATOR", "HELPER"]) })).max(30).parse(crew);
      const warnings = await setCrew(id.parse(jobId), c, user.id);
      return { ok: true, message: warnings.length ? `Crew saved, with ${warnings.length} warning(s).` : "Crew saved.", warnings };
    },
    "Couldn't save the crew.",
    ["/engineering/jobs", "/calendar"],
  );
}

export async function jobStatusAction(jobId: string, status: string): Promise<ActionResult> {
  const { user } = await requirePermission("ops.manage");
  return wrap(
    async () => {
      await setJobStatus(id.parse(jobId), z.enum(["PLANNED", "ONGOING", "ON_HOLD", "DONE", "CANCELLED"]).parse(status), user.id);
      return { ok: true, message: "Job updated." };
    },
    "Couldn't update the job.",
    ["/engineering/jobs"],
  );
}

const reportSchema = z.object({
  jobOrderId: id,
  date: ymd,
  progressPct: z.coerce.number().int().min(0).max(100),
  sqmDone: z.array(z.object({ coat: z.coerce.number().int().min(1).max(10), sqm: z.coerce.number().min(0).max(1_000_000) })).max(10),
  materials: z.array(z.object({ stockItemId: id, qty: z.coerce.number().min(0).max(100_000) })).max(30),
  weather: z.string().max(60).optional().nullable(),
  issues: z.string().max(2000).optional().nullable(),
  photoUploadIds: z.array(z.object({ uploadId: id, caption: z.string().max(200).optional(), kind: z.enum(["BEFORE", "AFTER", "PROGRESS"]) })).max(20).optional(),
});

/** Applicators report only on jobs they're assigned to; Engineering on any. */
export async function dailyReportAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission(["ops.manage", "me.jobs"]);
  return wrap(
    async () => {
      const v = reportSchema.parse(input);
      if (!can(user, "ops.manage")) {
        const assigned = user.employeeId ? await db.jobAssignment.findFirst({ where: { jobOrderId: v.jobOrderId, employeeId: user.employeeId } }) : null;
        if (!assigned) throw new OpsError("You're not on this job.");
      }
      if (v.date > toManilaYmd()) throw new OpsError("The report date is in the future.");
      await addDailyReport({ ...v, photos: v.photoUploadIds }, user.id);
      return { ok: true, message: "Report saved." };
    },
    "Couldn't save the report.",
    ["/engineering/jobs", "/me/jobs"],
  );
}

export async function jobPhotoAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission(["ops.manage", "me.jobs"]);
  return wrap(
    async () => {
      const jobId = id.parse(fd.get("jobOrderId"));
      if (!can(user, "ops.manage")) {
        const assigned = user.employeeId ? await db.jobAssignment.findFirst({ where: { jobOrderId: jobId, employeeId: user.employeeId } }) : null;
        if (!assigned) throw new OpsError("You're not on this job.");
      }
      const file = fd.get("file");
      if (!(file instanceof File)) throw new OpsError("Choose a photo.");
      const up = await saveUpload(file, { ownerId: user.id, folder: `jobs/${jobId}` });
      return { ok: true, id: up.id, message: "Photo uploaded." };
    },
    "Couldn't upload the photo.",
    [],
  );
}

export async function addJobCostAction(jobId: string, description: string, amount: number, day: string): Promise<ActionResult> {
  const { user } = await requirePermission("ops.manage");
  return wrap(
    async () => {
      const row = await db.jobCost.create({ data: { jobOrderId: id.parse(jobId), description: z.string().trim().min(2).max(200).parse(description), amountCentavos: pesosToCentavos(pesos.parse(amount)), date: new Date(`${ymd.parse(day)}T00:00:00Z`) } });
      await audit({ actorId: user.id, action: "CREATE", entity: "JobCost", entityId: row.id, after: row });
      return { ok: true, message: "Cost added." };
    },
    "Couldn't add the cost.",
    ["/engineering/jobs"],
  );
}

export async function completeJobAction(jobId: string, input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("ops.manage");
  return wrap(
    async () => {
      const v = z.object({ warrantyYears: z.coerce.number().int().min(0).max(25), terms: z.string().max(2000).optional(), invoice: z.boolean().optional() }).parse(input);
      if (v.invoice && !can(user, "accounting.manage") && !can(user, "ops.manage")) throw new OpsError("You can't invoice.");
      await completeJob(id.parse(jobId), v, user.id);
      return { ok: true, message: v.invoice ? "Job completed and invoiced." : "Job completed." };
    },
    "Couldn't complete the job.",
    ["/engineering/jobs", "/admin/accounting"],
  );
}

// ── Inventory ───────────────────────────────────────────────────────────────

const itemSchema = z.object({
  itemType: z.enum(["RAW", "FINISHED", "PACKAGING", "TOOL"]),
  sku: z.string().trim().min(2).max(60).regex(/^[A-Za-z0-9 ._-]+$/, "Letters, numbers, spaces, dots and dashes only."),
  name: z.string().trim().min(2).max(160),
  unit: z.string().trim().min(1).max(20),
  reorderPoint: z.coerce.number().min(0).max(10_000_000),
  unitCost: pesos,
  productVariantId: z.string().max(40).optional(),
});

export async function saveItemAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("inventory.manage");
  return wrap(
    async () => {
      const v = itemSchema.parse(Object.fromEntries(fd));
      await ensureWarehouses();
      const row = await db.stockItem.create({ data: { itemType: v.itemType, sku: v.sku.toUpperCase().replace(/\s+/g, "-"), name: v.name, unit: v.unit, reorderPoint: v.reorderPoint, unitCostCentavos: pesosToCentavos(v.unitCost), productVariantId: v.productVariantId || null } });
      await audit({ actorId: user.id, action: "CREATE", entity: "StockItem", entityId: row.id, after: row });
      return { ok: true, message: "Item added.", id: row.id };
    },
    "Couldn't add the item.",
    ["/engineering/inventory"],
  );
}

export async function moveStockAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("inventory.manage");
  return wrap(
    async () => {
      const v = z
        .discriminatedUnion("kind", [
          z.object({ kind: z.literal("transfer"), stockItemId: id, qty, from: z.string().min(1), to: z.string().min(1), reason: z.string().max(300).optional() }),
          z.object({ kind: z.literal("adjust"), stockItemId: id, delta: z.coerce.number().refine((n) => n !== 0, "Enter a non-zero quantity."), warehouse: z.string().min(1), reason: z.string().trim().min(3, "Give a reason.").max(300), approved: z.boolean().optional() }),
        ])
        .parse(input);
      if (v.kind === "transfer") await transfer(v, user.id);
      else await adjust({ stockItemId: v.stockItemId, delta: v.delta, warehouse: v.warehouse, reason: v.reason, approvedById: v.approved && can(user, "inventory.approve") ? user.id : null }, user.id);
      return { ok: true, message: v.kind === "transfer" ? "Transferred." : "Adjusted." };
    },
    "Couldn't move the stock.",
    ["/engineering/inventory"],
  );
}

/** Large adjustment entered by Engineering, approved by Admin (inventory.approve). */
export async function approvedAdjustAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("inventory.approve");
  return wrap(
    async () => {
      const v = z.object({ stockItemId: id, delta: z.coerce.number().refine((n) => n !== 0), warehouse: z.string().min(1), reason: z.string().trim().min(3).max(300) }).parse(input);
      await adjust({ ...v, approvedById: user.id }, user.id);
      return { ok: true, message: "Approved and adjusted." };
    },
    "Couldn't adjust.",
    ["/engineering/inventory"],
  );
}

export async function stockCountAction(warehouse: string, counts: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("inventory.manage");
  return wrap(
    async () => {
      const c = z.array(z.object({ stockItemId: id, counted: z.coerce.number().min(0).max(10_000_000) })).min(1).max(500).parse(counts);
      const report = await postCount(z.string().min(1).parse(warehouse), c, user.id);
      const off = report.filter((r) => r.variance !== 0).length;
      return { ok: true, message: off ? `Count posted: ${off} item(s) adjusted.` : "Count posted: no variance." };
    },
    "Couldn't post the count.",
    ["/engineering/inventory"],
  );
}

export async function websiteAvailabilityAction(stockItemId: string, available: boolean): Promise<ActionResult> {
  const { user } = await requirePermission("inventory.manage");
  return wrap(
    async () => {
      await setWebsiteAvailability(id.parse(stockItemId), available, user.id);
      return { ok: true, message: available ? "The website will show it as available." : "The website will show it as unavailable." };
    },
    "Couldn't update the website.",
    ["/engineering/inventory"],
  );
}

// ── Purchasing ──────────────────────────────────────────────────────────────

export async function saveSupplierAction(fd: FormData): Promise<ActionResult> {
  const { user } = await requirePermission("inventory.manage");
  return wrap(
    async () => {
      const v = z.object({ name: z.string().trim().min(2).max(160), contact: z.string().max(120).optional(), email: z.string().max(160).optional(), phone: z.string().max(40).optional(), address: z.string().max(300).optional() }).parse(Object.fromEntries(fd));
      const row = await db.supplier.create({ data: { name: v.name, contact: v.contact || null, email: v.email || null, phone: v.phone || null, address: v.address || null } });
      await audit({ actorId: user.id, action: "CREATE", entity: "Supplier", entityId: row.id, after: row });
      return { ok: true, message: "Supplier added.", id: row.id };
    },
    "Couldn't add the supplier.",
    ["/engineering/inventory"],
  );
}

export async function createPoAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("inventory.manage");
  return wrap(
    async () => {
      const v = z.object({ supplierId: id, expectedDate: ymd.optional().nullable(), notes: z.string().max(2000).optional().nullable(), vat: pesos.optional(), lines: z.array(z.object({ stockItemId: id, qty, unitCost: pesos })).min(1).max(100) }).parse(input);
      const po = await createPo({ supplierId: v.supplierId, expectedDate: v.expectedDate ?? null, notes: v.notes ?? null, vatCentavos: v.vat ? pesosToCentavos(v.vat) : 0, lines: v.lines.map((l) => ({ stockItemId: l.stockItemId, qty: l.qty, unitCostCentavos: pesosToCentavos(l.unitCost) })) }, user.id);
      return { ok: true, message: `Purchase order ${po.number} created.`, id: po.id };
    },
    "Couldn't create the purchase order.",
    ["/engineering/inventory"],
  );
}

export async function approvePoAction(poId: string): Promise<ActionResult> {
  const { user } = await requirePermission(["inventory.approve", "inventory.manage"]);
  return wrap(
    async () => {
      const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id: id.parse(poId) } });
      const limit = ((await db.setting.findUnique({ where: { key: "inventory.poApprovalCentavos" } }))?.value as number | undefined) ?? 5_000_000;
      if (po.totalCentavos > limit && !can(user, "inventory.approve")) throw new OpsError("Purchase orders above the limit need Admin approval.");
      await approvePo(po.id, user.id);
      return { ok: true, message: "Approved." };
    },
    "Couldn't approve.",
    ["/engineering/inventory"],
  );
}

export async function poPdfAction(poId: string): Promise<ActionResult> {
  const { user } = await requirePermission("inventory.manage");
  return wrap(async () => ({ ok: true, id: await poPdf(id.parse(poId), user.id), message: "PDF ready." }), "Couldn't create the PDF.", ["/engineering/inventory"]);
}

export async function receivePoAction(poId: string, receipts: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("inventory.manage");
  return wrap(
    async () => {
      await receivePo(id.parse(poId), z.array(z.object({ lineId: id, qty: z.coerce.number().min(0).max(10_000_000) })).parse(receipts), user.id);
      return { ok: true, message: "Received into the plant warehouse." };
    },
    "Couldn't receive.",
    ["/engineering/inventory"],
  );
}

export async function billPoAction(poId: string, billNo: string, dueDate: string): Promise<ActionResult> {
  const { user } = await requirePermission(["inventory.manage", "accounting.manage"]);
  return wrap(
    async () => {
      await billPo(id.parse(poId), z.string().trim().min(1, "Enter the supplier's bill number.").max(60).parse(billNo), ymd.parse(dueDate), user.id);
      return { ok: true, message: "Billed to accounting." };
    },
    "Couldn't bill the purchase order.",
    ["/engineering/inventory", "/admin/accounting"],
  );
}

// ── Production ──────────────────────────────────────────────────────────────

export async function saveBomAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("production.manage");
  return wrap(
    async () => {
      const v = z.object({ productId: id, name: z.string().trim().min(2).max(120), batchSize: qty, lines: z.array(z.object({ stockItemId: id, qty })).min(1).max(50) }).parse(input);
      const b = await saveBom(v, user.id);
      return { ok: true, message: "Formula saved.", id: b.id };
    },
    "Couldn't save the formula.",
    ["/engineering/production"],
  );
}

export async function planBatchAction(input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("production.manage");
  return wrap(
    async () => {
      const v = z.object({ productId: id, bomId: id, outputStockItemId: id, colorName: z.string().max(60).optional().nullable(), qtyPlanned: qty, plannedDate: ymd, notes: z.string().max(1000).optional().nullable() }).parse(input);
      const b = await planBatch(v, user.id);
      return { ok: true, message: `Batch ${b.batchNo} planned.`, id: b.id };
    },
    "Couldn't plan the batch.",
    ["/engineering/production", "/calendar"],
  );
}

export async function batchAction(batchId: string, input: unknown): Promise<ActionResult> {
  const { user } = await requirePermission("production.manage");
  return wrap(
    async () => {
      const v = z
        .discriminatedUnion("kind", [
          z.object({ kind: z.literal("start"), override: z.boolean().optional() }),
          z.object({ kind: z.literal("qc"), test: z.string().trim().min(2).max(60), result: z.string().trim().min(1).max(200), passed: z.boolean(), notes: z.string().max(500).optional() }),
          z.object({ kind: z.literal("complete"), qtyProduced: qty, lot: z.string().max(60).optional() }),
          z.object({ kind: z.literal("reject"), reason: z.string().trim().min(3).max(500) }),
        ])
        .parse(input);
      const b = id.parse(batchId);
      if (v.kind === "start") await startBatch(b, user.id, Boolean(v.override) && can(user, "inventory.approve"));
      else if (v.kind === "qc") await addQc(b, v, user.id);
      else if (v.kind === "complete") await completeBatch(b, v, user.id);
      else await rejectBatch(b, v.reason, user.id);
      return { ok: true, message: v.kind === "start" ? "Started; materials issued." : v.kind === "qc" ? "QC recorded." : v.kind === "complete" ? "Completed; finished goods received." : "Batch rejected." };
    },
    "Couldn't update the batch.",
    ["/engineering/production", "/engineering/inventory"],
  );
}
