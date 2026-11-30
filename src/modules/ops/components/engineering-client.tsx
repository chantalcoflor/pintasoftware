"use client";

import { Calculator, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { INSPECTION_CHECKLIST, INSPECTION_SURFACES, PAINT_SYSTEMS } from "@/config/paint-systems";
import { formatPHP } from "@/lib/money";

import {
  completeJobAction,
  createInspectionAction,
  createJobAction,
  decideQuotationAction,
  inspectionUploadAction,
  jobStatusAction,
  addJobCostAction,
  saveInspectionAction,
  saveQuotationAction,
  sendQuotationAction,
  setCrewAction,
  type ActionResult,
} from "../actions";
import { lineTotal, quotationTotals, unitsNeeded } from "../calc";

export const field = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9";
export const lbl = "block space-y-1.5 text-sm font-medium";

export function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    router,
    run: (fn: () => Promise<ActionResult>, after?: (r: ActionResult) => void) =>
      start(async () => {
        const r = await fn();
        if (r.ok) {
          if (r.message) toast.success(r.message);
          for (const w of r.warnings ?? []) toast.warning(w);
          after?.(r);
          router.refresh();
        } else toast.error(r.error ?? "Something went wrong.");
      }),
  };
}

// ── Inspections ─────────────────────────────────────────────────────────────

export function ScheduleInspection({ customers, engineers, today, leadId, customerId, address }: { customers: Array<{ id: string; name: string }>; engineers: Array<{ id: string; name: string | null }>; today: string; leadId?: string; customerId?: string; address?: string }) {
  const { pending, run } = useAct();
  const [v, setV] = useState({ customerId: customerId ?? customers[0]?.id ?? "", address: address ?? "", day: today, time: "09:00", engineerId: engineers[0]?.id ?? "" });
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
      <label className={lbl}>
        Customer
        <select className={field} value={v.customerId} onChange={(e) => setV({ ...v, customerId: e.target.value })}>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className={`${lbl} lg:col-span-2`}>
        Site address
        <input className={field} value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} />
      </label>
      <label className={lbl}>
        Date
        <input type="date" className={field} value={v.day} onChange={(e) => setV({ ...v, day: e.target.value })} />
      </label>
      <label className={lbl}>
        Time
        <input type="time" className={field} value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} />
      </label>
      <label className={lbl}>
        Engineer
        <select className={field} value={v.engineerId} onChange={(e) => setV({ ...v, engineerId: e.target.value })}>
          {engineers.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
      <div>
        <Button disabled={pending} onClick={() => run(() => createInspectionAction({ ...v, leadId }))}>
          Schedule inspection
        </Button>
      </div>
    </div>
  );
}

export interface InspectionState {
  id: string;
  surfaceType: string | null;
  areaSqm: number | null;
  checklist: Array<{ item: string; ok: boolean; note?: string }>;
  findings: string | null;
  moistureNotes: string | null;
  recommendation: string | null;
  paintSystem: Array<{ productCode: string; role: string; coats: number }>;
  status: string;
}

export function InspectionForm({ i, editable }: { i: InspectionState; editable: boolean }) {
  const { pending, run } = useAct();
  const [s, setS] = useState({
    surfaceType: i.surfaceType ?? "",
    areaSqm: i.areaSqm ? String(i.areaSqm) : "",
    checklist: INSPECTION_CHECKLIST.map((item) => i.checklist.find((c) => c.item === item) ?? { item, ok: true, note: "" }),
    findings: i.findings ?? "",
    moistureNotes: i.moistureNotes ?? "",
    recommendation: i.recommendation ?? "",
    paintSystem: i.paintSystem,
  });
  const suggest = () => {
    const sys = PAINT_SYSTEMS.find((p) => p.surface === INSPECTION_SURFACES.find((x) => x.key === s.surfaceType)?.system);
    if (sys) setS({ ...s, paintSystem: sys.steps.map((st) => ({ productCode: st.code, role: st.role, coats: st.coats })), recommendation: s.recommendation || `${sys.title}: ${sys.description}` });
  };
  const save = (status?: string) =>
    run(() => saveInspectionAction(i.id, { ...s, areaSqm: s.areaSqm ? Number(s.areaSqm) : undefined, checklist: s.checklist.map((c) => ({ item: c.item, ok: c.ok, note: c.note || undefined })), status }));
  return (
    <fieldset disabled={!editable || pending} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={lbl}>
          Surface
          <select className={field} value={s.surfaceType} onChange={(e) => setS({ ...s, surfaceType: e.target.value })}>
            <option value="">Pick…</option>
            {INSPECTION_SURFACES.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Measured area (m²)
          <input className={field} inputMode="decimal" value={s.areaSqm} onChange={(e) => setS({ ...s, areaSqm: e.target.value })} />
        </label>
        <div className="flex items-end">
          <Button type="button" variant="outline" onClick={suggest} disabled={!s.surfaceType}>
            Suggest paint system
          </Button>
        </div>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Condition checklist</legend>
        {s.checklist.map((c, k) => (
          <div key={c.item} className="grid items-center gap-2 sm:grid-cols-[220px_auto_1fr]">
            <span className="text-sm">{c.item}</span>
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" checked={!c.ok} onChange={(e) => setS({ ...s, checklist: s.checklist.map((x, j) => (j === k ? { ...x, ok: !e.target.checked } : x)) })} /> Needs attention
            </label>
            <input aria-label={`Note: ${c.item}`} className={field} value={c.note ?? ""} onChange={(e) => setS({ ...s, checklist: s.checklist.map((x, j) => (j === k ? { ...x, note: e.target.value } : x)) })} />
          </div>
        ))}
      </fieldset>
      <label className={lbl}>
        Moisture, cracks and rust
        <textarea className="min-h-16 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={s.moistureNotes} onChange={(e) => setS({ ...s, moistureNotes: e.target.value })} />
      </label>
      <label className={lbl}>
        Findings
        <textarea className="min-h-20 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={s.findings} onChange={(e) => setS({ ...s, findings: e.target.value })} />
      </label>
      <div className="space-y-2">
        <p className="text-sm font-medium">Recommended paint system</p>
        {s.paintSystem.map((p, k) => (
          <div key={k} className="grid gap-2 sm:grid-cols-[1fr_1fr_100px_auto]">
            <input aria-label={`Product, step ${k + 1}`} className={field} value={p.productCode} onChange={(e) => setS({ ...s, paintSystem: s.paintSystem.map((x, j) => (j === k ? { ...x, productCode: e.target.value } : x)) })} />
            <input aria-label={`Role, step ${k + 1}`} className={field} value={p.role} onChange={(e) => setS({ ...s, paintSystem: s.paintSystem.map((x, j) => (j === k ? { ...x, role: e.target.value } : x)) })} />
            <input aria-label={`Coats, step ${k + 1}`} className={field} inputMode="numeric" value={p.coats} onChange={(e) => setS({ ...s, paintSystem: s.paintSystem.map((x, j) => (j === k ? { ...x, coats: Number(e.target.value) || 0 } : x)) })} />
            <Button type="button" size="icon" variant="ghost" aria-label={`Remove step ${k + 1}`} onClick={() => setS({ ...s, paintSystem: s.paintSystem.filter((_, j) => j !== k) })}>
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setS({ ...s, paintSystem: [...s.paintSystem, { productCode: "", role: "TOPCOAT", coats: 2 }] })}>
          <Plus data-icon="inline-start" /> Add step
        </Button>
        <textarea aria-label="Recommendation" className="min-h-16 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={s.recommendation} onChange={(e) => setS({ ...s, recommendation: e.target.value })} placeholder="Recommendation for the customer" />
      </div>
      {editable ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => save()}>
            Save
          </Button>
          {i.status !== "DONE" ? (
            <Button type="button" variant="outline" onClick={() => save("DONE")}>
              Save and mark done
            </Button>
          ) : null}
          {i.status === "TENTATIVE" ? (
            <Button type="button" variant="outline" onClick={() => save("SCHEDULED")}>
              Confirm schedule
            </Button>
          ) : null}
          <Button type="button" variant="ghost" onClick={() => confirm("Cancel this inspection?") && save("CANCELLED")}>
            Cancel inspection
          </Button>
        </div>
      ) : null}
    </fieldset>
  );
}

export function InspectionPhotoUpload({ inspectionId }: { inspectionId: string }) {
  const { pending, run } = useAct();
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("inspectionId", inspectionId);
        fd.set("kind", "photo");
        run(() => inspectionUploadAction(fd), () => setKey((k) => k + 1));
      }}
    >
      <label className={lbl}>
        Photo
        <input name="file" type="file" accept="image/*" capture="environment" required className="block text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5" />
      </label>
      <label className={lbl}>
        Caption
        <input name="caption" className={field} />
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        Add photo
      </Button>
    </form>
  );
}

/** Customer signs on the device; saved as a PNG upload. */
export function SignaturePad({ inspectionId }: { inspectionId: string }) {
  const { pending, run } = useAct();
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [dirty, setDirty] = useState(false);
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - r.left) * e.currentTarget.width) / r.width, ((e.clientY - r.top) * e.currentTarget.height) / r.height] as const;
  };
  return (
    <div className="space-y-2">
      <canvas
        ref={ref}
        width={600}
        height={180}
        aria-label="Signature pad: sign with your finger or mouse"
        role="img"
        className="h-36 w-full touch-none rounded-lg border bg-white"
        onPointerDown={(e) => {
          drawing.current = true;
          const ctx = e.currentTarget.getContext("2d")!;
          ctx.lineWidth = 2.5;
          ctx.lineCap = "round";
          ctx.strokeStyle = "#0b2131";
          ctx.beginPath();
          ctx.moveTo(...pos(e));
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = e.currentTarget.getContext("2d")!;
          ctx.lineTo(...pos(e));
          ctx.stroke();
          setDirty(true);
        }}
        onPointerUp={() => (drawing.current = false)}
      />
      <div className="flex gap-2">
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            ref.current?.getContext("2d")?.clearRect(0, 0, 600, 180);
            setDirty(false);
          }}
        >
          Clear
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!dirty || pending}
          onClick={() =>
            ref.current?.toBlob((blob) => {
              if (!blob) return;
              const fd = new FormData();
              fd.set("inspectionId", inspectionId);
              fd.set("kind", "signature");
              fd.set("file", new File([blob], "signature.png", { type: "image/png" }));
              run(() => inspectionUploadAction(fd));
            }, "image/png")
          }
        >
          Save signature
        </Button>
      </div>
    </div>
  );
}

// ── Quotations ──────────────────────────────────────────────────────────────

export interface VariantOption {
  id: string;
  label: string;
  sku: string;
  unit: string;
  priceCentavos: number | null;
  coverage: number | null;
  colors: string[];
}

interface Line {
  kind: "PRODUCT" | "SERVICE";
  productVariantId: string | null;
  description: string;
  colorName: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  priceOverrideReason: string;
}

const SERVICES = ["Surface preparation", "Application per m²", "Labor", "Mobilization", "Scaffolding"];

export function QuotationEditor(p: {
  customers: Array<{ id: string; name: string }>;
  variants: VariantOption[];
  today: string;
  validUntil: string;
  vatMode: "INCLUSIVE" | "EXCLUSIVE";
  vatRateBps: number;
  initial?: { customerId: string; leadId?: string | null; inspectionId?: string | null; area?: number | null; lines?: Line[]; discount?: string; notes?: string; terms?: string };
  reviseOf?: string;
}) {
  const { pending, run, router } = useAct();
  const [customerId, setCustomer] = useState(p.initial?.customerId ?? p.customers[0]?.id ?? "");
  const [vatMode, setVat] = useState(p.vatMode);
  const [issueDate, setIssue] = useState(p.today);
  const [validUntil, setValid] = useState(p.validUntil);
  const [discount, setDiscount] = useState(p.initial?.discount ?? "0");
  const [notes, setNotes] = useState(p.initial?.notes ?? "");
  const [terms, setTerms] = useState(p.initial?.terms ?? "");
  const [lines, setLines] = useState<Line[]>(p.initial?.lines ?? []);
  const [area, setArea] = useState(p.initial?.area ? String(p.initial.area) : "");
  const [coats, setCoats] = useState("2");
  const c = (x: string) => Math.round((Number(x) || 0) * 100);
  const totals = quotationTotals(lines.map((l) => lineTotal(Number(l.quantity) || 0, c(l.unitPrice))), c(discount), { mode: vatMode, rateBps: p.vatRateBps });
  const set = (k: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === k ? { ...l, ...patch } : l)));
  const addProduct = (variantId: string) => {
    const v = p.variants.find((x) => x.id === variantId);
    if (!v) return;
    const q = unitsNeeded(Number(area) || 0, Number(coats) || 0, v.coverage);
    setLines((ls) => [...ls, { kind: "PRODUCT", productVariantId: v.id, description: v.label, colorName: v.colors[0] ?? "", unit: v.unit, quantity: q ? String(q) : "1", unitPrice: v.priceCentavos !== null ? String(v.priceCentavos / 100) : "", priceOverrideReason: "" }]);
  };
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={lbl}>
          Customer
          <select className={field} value={customerId} onChange={(e) => setCustomer(e.target.value)} disabled={Boolean(p.reviseOf)}>
            {p.customers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Issue date
          <input type="date" className={field} value={issueDate} onChange={(e) => setIssue(e.target.value)} />
        </label>
        <label className={lbl}>
          Valid until
          <input type="date" className={field} value={validUntil} onChange={(e) => setValid(e.target.value)} />
        </label>
        <label className={lbl}>
          VAT
          <select className={field} value={vatMode} onChange={(e) => setVat(e.target.value as "INCLUSIVE" | "EXCLUSIVE")}>
            <option value="INCLUSIVE">Prices include VAT (like the website)</option>
            <option value="EXCLUSIVE">VAT added on top</option>
          </select>
        </label>
      </div>
      <div className="rounded-xl border bg-muted/30 p-3">
        <p className="mb-2 flex items-center gap-2 text-sm font-medium">
          <Calculator className="size-4" aria-hidden /> Coverage helper: products added below use area × coats ÷ coverage
        </p>
        <div className="grid gap-3 sm:grid-cols-[140px_100px_1fr]">
          <label className={lbl}>
            Area (m²)
            <input className={field} inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} />
          </label>
          <label className={lbl}>
            Coats
            <input className={field} inputMode="numeric" value={coats} onChange={(e) => setCoats(e.target.value)} />
          </label>
          <label className={lbl}>
            Add a product
            <select className={field} value="" onChange={(e) => addProduct(e.target.value)}>
              <option value="">Pick from the catalog…</option>
              {p.variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} {v.priceCentavos !== null ? `· ${formatPHP(v.priceCentavos)}/${v.unit}` : "· quote"}
                  {v.coverage ? ` · ${v.coverage} m²/${v.unit}` : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="space-y-2">
        {lines.map((l, k) => {
          const v = l.productVariantId ? p.variants.find((x) => x.id === l.productVariantId) : null;
          const overridden = v && v.priceCentavos !== null && c(l.unitPrice) !== v.priceCentavos;
          return (
            <div key={k} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[2fr_1fr_90px_80px_120px_120px_auto]">
              <input aria-label={`Description, line ${k + 1}`} className={field} value={l.description} onChange={(e) => set(k, { description: e.target.value })} />
              {l.kind === "PRODUCT" && v?.colors.length ? (
                <select aria-label={`Color, line ${k + 1}`} className={field} value={l.colorName} onChange={(e) => set(k, { colorName: e.target.value })}>
                  {v.colors.map((col) => (
                    <option key={col}>{col}</option>
                  ))}
                </select>
              ) : (
                <input aria-label={`Color, line ${k + 1}`} className={field} placeholder={l.kind === "SERVICE" ? "—" : "Color"} value={l.colorName} onChange={(e) => set(k, { colorName: e.target.value })} disabled={l.kind === "SERVICE"} />
              )}
              <input aria-label={`Quantity, line ${k + 1}`} className={field} inputMode="decimal" value={l.quantity} onChange={(e) => set(k, { quantity: e.target.value })} />
              <input aria-label={`Unit, line ${k + 1}`} className={field} value={l.unit} onChange={(e) => set(k, { unit: e.target.value })} />
              <input aria-label={`Unit price, line ${k + 1}`} className={field} inputMode="decimal" value={l.unitPrice} onChange={(e) => set(k, { unitPrice: e.target.value })} />
              <span className="flex items-center justify-end text-sm tabular-nums">{formatPHP(lineTotal(Number(l.quantity) || 0, c(l.unitPrice)))}</span>
              <Button type="button" size="icon" variant="ghost" aria-label={`Remove line ${k + 1}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== k))}>
                <Trash2 />
              </Button>
              {overridden ? <input aria-label={`Reason for the price change, line ${k + 1}`} placeholder={`Website price ${formatPHP(v.priceCentavos!)}: why the change?`} className={`${field} sm:col-span-7`} value={l.priceOverrideReason} onChange={(e) => set(k, { priceOverrideReason: e.target.value })} /> : null}
            </div>
          );
        })}
        <div className="flex flex-wrap gap-2">
          {SERVICES.map((sv) => (
            <Button key={sv} type="button" size="sm" variant="outline" onClick={() => setLines((ls) => [...ls, { kind: "SERVICE", productVariantId: null, description: sv, colorName: "", unit: sv.includes("m²") ? "m²" : "lot", quantity: sv.includes("m²") && area ? area : "1", unitPrice: "", priceOverrideReason: "" }])}>
              <Plus data-icon="inline-start" /> {sv}
            </Button>
          ))}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="grid gap-3">
          <label className={lbl}>
            Notes
            <textarea className="min-h-16 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <label className={lbl}>
            Terms (blank = standard terms)
            <textarea className="min-h-16 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={terms} onChange={(e) => setTerms(e.target.value)} />
          </label>
        </div>
        <div className="space-y-1 rounded-xl border p-3 text-sm">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatPHP(totals.subtotalCentavos)}</span>
          </div>
          <label className="flex items-center justify-between gap-2">
            <span>Discount (₱)</span>
            <input className={`${field} w-32 text-right`} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </label>
          <div className="flex justify-between text-muted-foreground">
            <span>VAT {p.vatRateBps / 100}% {vatMode === "INCLUSIVE" ? "included" : "added"}</span>
            <span className="tabular-nums">{formatPHP(totals.vatCentavos)}</span>
          </div>
          <div className="flex justify-between border-t pt-1 text-base font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{formatPHP(totals.totalCentavos)}</span>
          </div>
          <Button
            className="mt-2 w-full"
            disabled={pending || !lines.length || !customerId}
            onClick={() =>
              run(
                () =>
                  saveQuotationAction(
                    {
                      customerId,
                      leadId: p.initial?.leadId ?? null,
                      inspectionId: p.initial?.inspectionId ?? null,
                      issueDate,
                      validUntil,
                      vatMode,
                      discount: Number(discount) || 0,
                      terms: terms || null,
                      notes: notes || null,
                      lines: lines.map((l) => ({ kind: l.kind, productVariantId: l.productVariantId, description: l.description, colorName: l.colorName || null, unit: l.unit, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice) || 0, priceOverrideReason: l.priceOverrideReason || null })),
                    },
                    p.reviseOf,
                  ),
                (r) => r.id && router.push(`/engineering/quotations/${r.id}`),
              )
            }
          >
            {p.reviseOf ? "Save revision" : "Save quotation"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function QuotationButtons({ id, status, canManage, conversationHref }: { id: string; status: string; canManage: boolean; conversationHref: string | null }) {
  const { pending, run, router } = useAct();
  if (!canManage) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {status === "DRAFT" ? (
        <Button disabled={pending} onClick={() => run(() => sendQuotationAction(id), (r) => r.id && conversationHref && router.push(`/engineering/inbox?c=${r.id}`))}>
          Mark sent
        </Button>
      ) : null}
      {status === "DRAFT" || status === "SENT" ? (
        <>
          <Button variant="outline" disabled={pending} onClick={() => run(() => decideQuotationAction(id, "ACCEPTED"))}>
            Accepted
          </Button>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              const reason = prompt("Why did the customer reject it?");
              if (reason) run(() => decideQuotationAction(id, "REJECTED", reason));
            }}
          >
            Rejected
          </Button>
        </>
      ) : null}
    </div>
  );
}

// ── Jobs ────────────────────────────────────────────────────────────────────

export function NewJobForm({ customers, quotation, today }: { customers: Array<{ id: string; name: string }>; quotation?: { id: string; customerId: string; title: string; address: string; scope: string; total: number } | null; today: string }) {
  const { pending, run, router } = useAct();
  const [v, setV] = useState({
    customerId: quotation?.customerId ?? customers[0]?.id ?? "",
    title: quotation?.title ?? "",
    siteAddress: quotation?.address ?? "",
    scope: quotation?.scope ?? "",
    startDate: today,
    endDate: today,
    contract: quotation ? String(quotation.total / 100) : "",
  });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={lbl}>
        Customer
        <select className={field} value={v.customerId} disabled={Boolean(quotation)} onChange={(e) => setV({ ...v, customerId: e.target.value })}>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        Job title
        <input className={field} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
      </label>
      <label className={`${lbl} sm:col-span-2`}>
        Site address
        <input className={field} value={v.siteAddress} onChange={(e) => setV({ ...v, siteAddress: e.target.value })} />
      </label>
      <label className={`${lbl} sm:col-span-2`}>
        Scope of work
        <textarea className="min-h-20 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={v.scope} onChange={(e) => setV({ ...v, scope: e.target.value })} />
      </label>
      <label className={lbl}>
        Start
        <input type="date" className={field} value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value })} />
      </label>
      <label className={lbl}>
        End
        <input type="date" className={field} value={v.endDate} onChange={(e) => setV({ ...v, endDate: e.target.value })} />
      </label>
      <label className={lbl}>
        Contract price (₱)
        <input className={field} inputMode="decimal" value={v.contract} onChange={(e) => setV({ ...v, contract: e.target.value })} />
      </label>
      <div className="flex items-end">
        <Button disabled={pending} onClick={() => run(() => createJobAction({ ...v, quotationId: quotation?.id ?? null, contract: v.contract ? Number(v.contract) : null }), (r) => r.id && router.push(`/engineering/jobs/${r.id}`))}>
          Create job order
        </Button>
      </div>
    </div>
  );
}

export function CrewPicker({ jobId, people, current }: { jobId: string; people: Array<{ id: string; name: string; field: boolean }>; current: Array<{ employeeId: string; role: "LEAD" | "APPLICATOR" | "HELPER" }> }) {
  const { pending, run } = useAct();
  const [crew, setCrew] = useState(current);
  return (
    <div className="space-y-2">
      <ul className="grid gap-1 sm:grid-cols-2">
        {people.map((p) => {
          const c = crew.find((x) => x.employeeId === p.id);
          return (
            <li key={p.id} className="flex items-center gap-2">
              <label className="flex min-h-9 flex-1 items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={Boolean(c)} onChange={(e) => setCrew((cs) => (e.target.checked ? [...cs, { employeeId: p.id, role: "APPLICATOR" }] : cs.filter((x) => x.employeeId !== p.id)))} />
                {p.name}
                {p.field ? <span className="text-xs text-muted-foreground">field</span> : null}
              </label>
              {c ? (
                <select aria-label={`Role for ${p.name}`} className={`${field} w-32`} value={c.role} onChange={(e) => setCrew((cs) => cs.map((x) => (x.employeeId === p.id ? { ...x, role: e.target.value as "LEAD" } : x)))}>
                  <option value="LEAD">Lead</option>
                  <option value="APPLICATOR">Applicator</option>
                  <option value="HELPER">Helper</option>
                </select>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Button disabled={pending} onClick={() => run(() => setCrewAction(jobId, crew))}>
        Save crew
      </Button>
    </div>
  );
}

export function JobStatusButtons({ jobId, status }: { jobId: string; status: string }) {
  const { pending, run } = useAct();
  const next: Record<string, string[]> = { PLANNED: ["ONGOING", "ON_HOLD", "CANCELLED"], ONGOING: ["ON_HOLD"], ON_HOLD: ["ONGOING", "CANCELLED"], DONE: [], CANCELLED: [] };
  const label: Record<string, string> = { ONGOING: "Start / resume", ON_HOLD: "Put on hold", CANCELLED: "Cancel job" };
  return (
    <div className="flex flex-wrap gap-2">
      {(next[status] ?? []).map((s) => (
        <Button key={s} size="sm" variant="outline" disabled={pending} onClick={() => (s !== "CANCELLED" || confirm("Cancel this job?")) && run(() => jobStatusAction(jobId, s))}>
          {label[s]}
        </Button>
      ))}
    </div>
  );
}

export function JobCostForm({ jobId, today }: { jobId: string; today: string }) {
  const { pending, run } = useAct();
  const [d, setD] = useState("");
  const [a, setA] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className={lbl}>
        Other cost
        <input className={field} value={d} onChange={(e) => setD(e.target.value)} placeholder="Scaffolding rental" />
      </label>
      <label className={lbl}>
        Amount (₱)
        <input className={`${field} w-32`} inputMode="decimal" value={a} onChange={(e) => setA(e.target.value)} />
      </label>
      <Button variant="outline" disabled={pending || !d || !a} onClick={() => run(() => addJobCostAction(jobId, d, Number(a), today), () => (setD(""), setA("")))}>
        Add cost
      </Button>
    </div>
  );
}

export function CompleteJob({ jobId, hasContract }: { jobId: string; hasContract: boolean }) {
  const { pending, run } = useAct();
  const [years, setYears] = useState("5");
  const [invoice, setInvoice] = useState(hasContract);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className={lbl}>
        Warranty (years) [CONFIRM per system]
        <input className={`${field} w-24`} inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} />
      </label>
      {hasContract ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={invoice} onChange={(e) => setInvoice(e.target.checked)} /> Create the invoice
        </label>
      ) : null}
      <Button disabled={pending} onClick={() => confirm("Mark the job complete?") && run(() => completeJobAction(jobId, { warrantyYears: Number(years) || 0, invoice }))}>
        Complete job
      </Button>
    </div>
  );
}
