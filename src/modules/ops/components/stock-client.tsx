"use client";

import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import {
  approvePoAction,
  batchAction,
  billPoAction,
  createPoAction,
  dailyReportAction,
  jobPhotoAction,
  moveStockAction,
  planBatchAction,
  poPdfAction,
  receivePoAction,
  saveBomAction,
  saveItemAction,
  saveSupplierAction,
  stockCountAction,
  websiteAvailabilityAction,
} from "../actions";

import { field, lbl, useAct } from "./engineering-client";

type Opt = { id: string; label: string };

// ── Daily field report (Engineering and the applicator's phone) ─────────────

// ── Field report drafts (kept on the phone) ─────────────────────────────────

const DRAFT_PREFIX = "pinta:report-draft:";
const QUEUE_PREFIX = "pinta:report-queue:";
interface ReportDraft {
  date?: string;
  progress?: string;
  coats?: Array<{ coat: string; sqm: string }>;
  used?: Array<{ stockItemId: string; qty: string }>;
  weather?: string;
  issues?: string;
  photos?: Array<{ uploadId: string; caption?: string; kind: "BEFORE" | "AFTER" | "PROGRESS" }>;
}
function readJson<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: the form still works online
  }
}
function removeKey(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function DailyReportForm({ jobId, today, materials, areaSqm }: { jobId: string; today: string; materials: Array<{ id: string; label: string; unit: string }>; areaSqm?: number | null }) {
  const { pending, run } = useAct();
  const [date, setDate] = useState(today);
  const [progress, setProgress] = useState("0");
  const [coats, setCoats] = useState([{ coat: "1", sqm: "" }]);
  const [used, setUsed] = useState<Array<{ stockItemId: string; qty: string }>>([]);
  const [weather, setWeather] = useState("Sunny");
  const [issues, setIssues] = useState("");
  const [photos, setPhotos] = useState<Array<{ uploadId: string; caption?: string; kind: "BEFORE" | "AFTER" | "PROGRESS" }>>([]);
  const [kind, setKind] = useState<"BEFORE" | "AFTER" | "PROGRESS">("PROGRESS");
  const [queued, setQueued] = useState(0);
  const draftKey = `${DRAFT_PREFIX}${jobId}`;
  const queueKey = `${QUEUE_PREFIX}${jobId}`;

  // Restore a draft saved on this phone (after mount: localStorage isn't there during server render)
  useEffect(() => {
    const d = readJson<ReportDraft>(draftKey);
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from device storage */
    if (d) {
      setDate(d.date ?? today);
      setProgress(d.progress ?? "0");
      setCoats(d.coats?.length ? d.coats : [{ coat: "1", sqm: "" }]);
      setUsed(d.used ?? []);
      setWeather(d.weather ?? "Sunny");
      setIssues(d.issues ?? "");
      setPhotos(d.photos ?? []);
    }
    setQueued(readJson<unknown[]>(queueKey)?.length ?? 0);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [draftKey, queueKey, today]);

  // Autosave every change
  useEffect(() => {
    writeJson(draftKey, { date, progress, coats, used, weather, issues, photos } satisfies ReportDraft);
  }, [draftKey, date, progress, coats, used, weather, issues, photos]);

  const clearForm = () => {
    setProgress("0");
    setCoats([{ coat: "1", sqm: "" }]);
    setUsed([]);
    setIssues("");
    setPhotos([]);
    removeKey(draftKey);
  };

  // Send reports queued while offline, oldest first
  const flush = useCallback(async () => {
    const q = readJson<unknown[]>(queueKey) ?? [];
    while (q.length) {
      try {
        const r = await dailyReportAction(q[0]);
        if (!r.ok) toast.error(`A saved report wasn't accepted: ${r.error ?? "unknown error"}`);
        else toast.success("A report saved offline was sent.");
      } catch {
        break; // still offline
      }
      q.shift();
      writeJson(queueKey, q);
    }
    setQueued(q.length);
  }, [queueKey]);
  useEffect(() => {
    // Deferred so the first send happens after mount (it updates the queued count)
    const t = navigator.onLine ? setTimeout(() => void flush(), 0) : undefined;
    window.addEventListener("online", flush);
    return () => {
      clearTimeout(t);
      window.removeEventListener("online", flush);
    };
  }, [flush]);

  const payload = () => ({
    jobOrderId: jobId,
    date,
    progressPct: Number(progress) || 0,
    sqmDone: coats.filter((c) => c.sqm).map((c) => ({ coat: Number(c.coat) || 1, sqm: Number(c.sqm) || 0 })),
    materials: used.filter((u) => Number(u.qty) > 0).map((u) => ({ stockItemId: u.stockItemId, qty: Number(u.qty) })),
    weather,
    issues: issues || null,
    photoUploadIds: photos,
  });
  const queue = (p: unknown) => {
    const q = [...(readJson<unknown[]>(queueKey) ?? []), p];
    writeJson(queueKey, q);
    setQueued(q.length);
    clearForm();
    toast.success("No signal. The report is saved on this phone and will be sent when you're back online.");
  };
  const submit = () => {
    const p = payload();
    if (!navigator.onLine) return queue(p);
    run(
      async () => {
        try {
          return await dailyReportAction(p);
        } catch {
          queue(p);
          return { ok: true };
        }
      },
      () => clearForm(),
    );
  };

  return (
    <div className="space-y-4">
      {queued ? (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-2 text-sm">
          {queued} report{queued === 1 ? "" : "s"} saved on this phone, waiting for signal.
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={lbl}>
          Date
          <input type="date" className={field} value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className={lbl}>
          Progress (%)
          <input className={field} inputMode="numeric" value={progress} onChange={(e) => setProgress(e.target.value)} />
        </label>
        <label className={lbl}>
          Weather
          <select className={field} value={weather} onChange={(e) => setWeather(e.target.value)}>
            {["Sunny", "Cloudy", "Light rain", "Heavy rain", "Windy"].map((w) => (
              <option key={w}>{w}</option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">m² done per coat{areaSqm ? ` (area ${areaSqm} m²)` : ""}</legend>
        {coats.map((c, k) => (
          <div key={k} className="flex gap-2">
            <input aria-label={`Coat number ${k + 1}`} className={`${field} w-20`} inputMode="numeric" value={c.coat} onChange={(e) => setCoats((cs) => cs.map((x, j) => (j === k ? { ...x, coat: e.target.value } : x)))} />
            <input aria-label={`m² done, coat ${k + 1}`} className={field} inputMode="decimal" value={c.sqm} onChange={(e) => setCoats((cs) => cs.map((x, j) => (j === k ? { ...x, sqm: e.target.value } : x)))} placeholder="m²" />
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setCoats((cs) => [...cs, { coat: String(cs.length + 1), sqm: "" }])}>
          <Plus data-icon="inline-start" /> Another coat
        </Button>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Materials used (taken from the truck / site stock)</legend>
        {used.map((u, k) => (
          <div key={k} className="flex gap-2">
            <select aria-label={`Material ${k + 1}`} className={field} value={u.stockItemId} onChange={(e) => setUsed((us) => us.map((x, j) => (j === k ? { ...x, stockItemId: e.target.value } : x)))}>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <input aria-label={`Quantity used, material ${k + 1}`} className={`${field} w-28`} inputMode="decimal" value={u.qty} onChange={(e) => setUsed((us) => us.map((x, j) => (j === k ? { ...x, qty: e.target.value } : x)))} />
            <Button type="button" size="icon" variant="ghost" aria-label={`Remove material ${k + 1}`} onClick={() => setUsed((us) => us.filter((_, j) => j !== k))}>
              <Trash2 />
            </Button>
          </div>
        ))}
        {materials.length ? (
          <Button type="button" size="sm" variant="outline" onClick={() => setUsed((us) => [...us, { stockItemId: materials[0]!.id, qty: "" }])}>
            <Plus data-icon="inline-start" /> Material
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">No stock on the truck yet.</p>
        )}
      </fieldset>
      <div className="flex flex-wrap items-end gap-2">
        <label className={lbl}>
          Photo
          <select className={`${field} w-32`} value={kind} onChange={(e) => setKind(e.target.value as "BEFORE")}>
            <option value="BEFORE">Before</option>
            <option value="PROGRESS">Progress</option>
            <option value="AFTER">After</option>
          </select>
        </label>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Take or choose a photo"
          className="block text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const fd = new FormData();
            fd.set("jobOrderId", jobId);
            fd.set("file", f);
            run(() => jobPhotoAction(fd), (r) => r.id && setPhotos((ps) => [...ps, { uploadId: r.id!, kind }]));
            e.target.value = "";
          }}
        />
        {photos.length ? <span className="text-xs text-muted-foreground">{photos.length} photo(s) attached</span> : null}
      </div>
      <label className={lbl}>
        Issues on site
        <textarea className="min-h-16 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={issues} onChange={(e) => setIssues(e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={pending} onClick={submit}>
          Submit report
        </Button>
        <Button type="button" variant="ghost" className="min-h-11" disabled={pending} onClick={clearForm}>
          Clear draft
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Your draft is saved on this phone as you type. Photos need signal to upload.</p>
    </div>
  );
}

// ── Inventory ───────────────────────────────────────────────────────────────

function FormShell({ action, children, className, button }: { action: (fd: FormData) => Promise<{ ok: boolean; message?: string; error?: string }>; children: React.ReactNode; className?: string; button: string }) {
  const { pending, run } = useAct();
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      className={className ?? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3"}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(() => action(fd), () => setKey((k) => k + 1));
      }}
    >
      {children}
      <div className="sm:col-span-2 lg:col-span-3">
        <Button type="submit" disabled={pending}>
          {button}
        </Button>
      </div>
    </form>
  );
}

export function ItemForm({ variants }: { variants: Opt[] }) {
  return (
    <FormShell action={saveItemAction} button="Add item">
      <label className={lbl}>
        Type
        <select name="itemType" className={field}>
          <option value="RAW">Raw material</option>
          <option value="FINISHED">Finished good</option>
          <option value="PACKAGING">Packaging</option>
          <option value="TOOL">Tool / PPE</option>
        </select>
      </label>
      <label className={lbl}>
        SKU (finished goods: the website SKU, e.g. C-RP100-WHT)
        <input name="sku" className={field} required />
      </label>
      <label className={lbl}>
        Name
        <input name="name" className={field} required />
      </label>
      <label className={lbl}>
        Unit
        <input name="unit" className={field} defaultValue="gal" required />
      </label>
      <label className={lbl}>
        Reorder point
        <input name="reorderPoint" className={field} inputMode="decimal" defaultValue="0" />
      </label>
      <label className={lbl}>
        Standard cost per unit (₱)
        <input name="unitCost" className={field} inputMode="decimal" defaultValue="0" />
      </label>
      <label className={lbl}>
        Website variant (finished goods)
        <select name="productVariantId" className={field} defaultValue="">
          <option value="">—</option>
          {variants.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
      </label>
    </FormShell>
  );
}

export function MoveForm({ items, warehouses, canApprove }: { items: Opt[]; warehouses: Opt[]; canApprove: boolean }) {
  const { pending, run } = useAct();
  const [kind, setKind] = useState<"transfer" | "adjust">("transfer");
  const [v, setV] = useState({ stockItemId: items[0]?.id ?? "", qty: "", from: "PLANT", to: "TRUCK", warehouse: "PLANT", reason: "", approved: false });
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
      <label className={lbl}>
        Movement
        <select className={field} value={kind} onChange={(e) => setKind(e.target.value as "transfer")}>
          <option value="transfer">Transfer between locations</option>
          <option value="adjust">Adjust (+ or −)</option>
        </select>
      </label>
      <label className={lbl}>
        Item
        <select className={field} value={v.stockItemId} onChange={(e) => setV({ ...v, stockItemId: e.target.value })}>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        {kind === "transfer" ? "Quantity" : "Change (negative to remove)"}
        <input className={field} inputMode="decimal" value={v.qty} onChange={(e) => setV({ ...v, qty: e.target.value })} />
      </label>
      {kind === "transfer" ? (
        <div className="grid grid-cols-2 gap-2">
          {(["from", "to"] as const).map((k) => (
            <label key={k} className={lbl}>
              {k === "from" ? "From" : "To"}
              <select className={field} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : (
        <label className={lbl}>
          Location
          <select className={field} value={v.warehouse} onChange={(e) => setV({ ...v, warehouse: e.target.value })}>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={`${lbl} lg:col-span-3`}>
        Reason
        <input className={field} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder={kind === "adjust" ? "Required: damaged, spilled, found…" : "Optional"} />
      </label>
      {kind === "adjust" && canApprove ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={v.approved} onChange={(e) => setV({ ...v, approved: e.target.checked })} /> I approve (large adjustment)
        </label>
      ) : null}
      <div>
        <Button
          disabled={pending || !v.qty}
          onClick={() =>
            run(() =>
              moveStockAction(
                kind === "transfer"
                  ? { kind, stockItemId: v.stockItemId, qty: Number(v.qty), from: v.from, to: v.to, reason: v.reason || undefined }
                  : { kind, stockItemId: v.stockItemId, delta: Number(v.qty), warehouse: v.warehouse, reason: v.reason, approved: v.approved },
              ),
            )
          }
        >
          Post movement
        </Button>
      </div>
    </div>
  );
}

export function CountForm({ warehouse, items }: { warehouse: string; items: Array<{ id: string; label: string; system: number; unit: string }> }) {
  const { pending, run } = useAct();
  const [counts, setCounts] = useState<Record<string, string>>({});
  return (
    <div className="space-y-2">
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-1 text-left font-medium">Item</th>
            <th className="py-1 text-right font-medium">System</th>
            <th className="py-1 text-right font-medium">Counted</th>
            <th className="py-1 text-right font-medium">Variance</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => {
            const c = counts[i.id];
            const variance = c === undefined || c === "" ? null : Math.round((Number(c) - i.system) * 1000) / 1000;
            return (
              <tr key={i.id} className="border-t">
                <td className="py-1">{i.label}</td>
                <td className="py-1 text-right tabular-nums">
                  {i.system} {i.unit}
                </td>
                <td className="py-1 text-right">
                  <input aria-label={`Counted: ${i.label}`} className={`${field} ml-auto w-28 text-right`} inputMode="decimal" value={c ?? ""} onChange={(e) => setCounts({ ...counts, [i.id]: e.target.value })} />
                </td>
                <td className={`py-1 text-right tabular-nums ${variance ? "font-medium text-warning" : "text-muted-foreground"}`}>{variance === null ? "" : variance}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Button disabled={pending || !Object.values(counts).some((x) => x !== "")} onClick={() => run(() => stockCountAction(warehouse, Object.entries(counts).filter(([, x]) => x !== "").map(([stockItemId, x]) => ({ stockItemId, counted: Number(x) }))), () => setCounts({}))}>
        Post count
      </Button>
    </div>
  );
}

export function AvailabilityButton({ id, available }: { id: string; available: boolean }) {
  const { pending, run } = useAct();
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => websiteAvailabilityAction(id, available))}>
      {available ? "Show as available on the website" : "Mark unavailable on the website"}
    </Button>
  );
}

export function SupplierForm() {
  return (
    <FormShell action={saveSupplierAction} button="Add supplier">
      <label className={lbl}>
        Name
        <input name="name" className={field} required />
      </label>
      <label className={lbl}>
        Contact person
        <input name="contact" className={field} />
      </label>
      <label className={lbl}>
        Phone
        <input name="phone" className={field} />
      </label>
      <label className={lbl}>
        Email
        <input name="email" type="email" className={field} />
      </label>
      <label className={`${lbl} lg:col-span-2`}>
        Address
        <input name="address" className={field} />
      </label>
    </FormShell>
  );
}

export function PoForm({ suppliers, items }: { suppliers: Opt[]; items: Array<Opt & { cost: number }> }) {
  const { pending, run } = useAct();
  const [supplierId, setSupplier] = useState(suppliers[0]?.id ?? "");
  const [lines, setLines] = useState<Array<{ stockItemId: string; qty: string; unitCost: string }>>([]);
  const [vat, setVat] = useState("0");
  const [expected, setExpected] = useState("");
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={lbl}>
          Supplier
          <select className={field} value={supplierId} onChange={(e) => setSupplier(e.target.value)}>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Deliver by
          <input type="date" className={field} value={expected} onChange={(e) => setExpected(e.target.value)} />
        </label>
        <label className={lbl}>
          Input VAT (₱)
          <input className={field} inputMode="decimal" value={vat} onChange={(e) => setVat(e.target.value)} />
        </label>
      </div>
      {lines.map((l, k) => (
        <div key={k} className="grid gap-2 sm:grid-cols-[2fr_120px_140px_auto]">
          <select aria-label={`PO item ${k + 1}`} className={field} value={l.stockItemId} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === k ? { ...x, stockItemId: e.target.value } : x)))}>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.label}
              </option>
            ))}
          </select>
          <input aria-label={`PO quantity ${k + 1}`} className={field} inputMode="decimal" value={l.qty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === k ? { ...x, qty: e.target.value } : x)))} />
          <input aria-label={`PO unit cost ${k + 1}`} className={field} inputMode="decimal" value={l.unitCost} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === k ? { ...x, unitCost: e.target.value } : x)))} />
          <Button type="button" size="icon" variant="ghost" aria-label={`Remove PO line ${k + 1}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== k))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!items.length} onClick={() => setLines((ls) => [...ls, { stockItemId: items[0]!.id, qty: "", unitCost: String(items[0]!.cost / 100) }])}>
          <Plus data-icon="inline-start" /> Line
        </Button>
        <Button disabled={pending || !lines.length || !supplierId} onClick={() => run(() => createPoAction({ supplierId, expectedDate: expected || null, vat: Number(vat) || 0, lines: lines.map((l) => ({ stockItemId: l.stockItemId, qty: Number(l.qty), unitCost: Number(l.unitCost) || 0 })) }), () => setLines([]))}>
          Create purchase order
        </Button>
      </div>
    </div>
  );
}

export function PoActions({ po, today }: { po: { id: string; number: string; status: string; lines: Array<{ id: string; label: string; open: number }> }; today: string }) {
  const { pending, run } = useAct();
  const [recv, setRecv] = useState<Record<string, string>>({});
  const [bill, setBill] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {po.status === "DRAFT" ? (
          <Button size="sm" disabled={pending} onClick={() => run(() => approvePoAction(po.id))}>
            Approve
          </Button>
        ) : null}
        {po.status !== "DRAFT" && po.status !== "CANCELLED" ? (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => poPdfAction(po.id), (r) => r.id && window.open(`/api/files/${r.id}?download`, "_blank"))}>
            PDF
          </Button>
        ) : null}
      </div>
      {["APPROVED", "SENT", "PARTIALLY_RECEIVED"].includes(po.status) ? (
        <div className="space-y-1">
          {po.lines
            .filter((l) => l.open > 0)
            .map((l) => (
              <label key={l.id} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {l.label} <span className="text-xs text-muted-foreground">({l.open} open)</span>
                </span>
                <input aria-label={`Receive ${l.label} on ${po.number}`} className={`${field} w-24 text-right`} inputMode="decimal" value={recv[l.id] ?? ""} onChange={(e) => setRecv({ ...recv, [l.id]: e.target.value })} />
              </label>
            ))}
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => receivePoAction(po.id, Object.entries(recv).filter(([, q]) => Number(q) > 0).map(([lineId, q]) => ({ lineId, qty: Number(q) }))), () => setRecv({}))}>
            Receive
          </Button>
        </div>
      ) : null}
      {["RECEIVED", "PARTIALLY_RECEIVED"].includes(po.status) ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className={lbl}>
            Supplier bill no. for {po.number}
            <input className={`${field} w-40`} value={bill} onChange={(e) => setBill(e.target.value)} />
          </label>
          <Button size="sm" variant="outline" disabled={pending || !bill} onClick={() => run(() => billPoAction(po.id, bill, today))}>
            Bill to accounting
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ── Production ──────────────────────────────────────────────────────────────

export function BomForm({ products, raws }: { products: Opt[]; raws: Opt[] }) {
  const { pending, run } = useAct();
  const [productId, setProduct] = useState(products[0]?.id ?? "");
  const [name, setName] = useState("Standard formula");
  const [batchSize, setBatch] = useState("100");
  const [lines, setLines] = useState<Array<{ stockItemId: string; qty: string }>>([]);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={lbl}>
          Product
          <select className={field} value={productId} onChange={(e) => setProduct(e.target.value)}>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Formula name
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className={lbl}>
          Batch size (output units)
          <input className={field} inputMode="decimal" value={batchSize} onChange={(e) => setBatch(e.target.value)} />
        </label>
      </div>
      {lines.map((l, k) => (
        <div key={k} className="grid gap-2 sm:grid-cols-[2fr_140px_auto]">
          <select aria-label={`Raw material ${k + 1}`} className={field} value={l.stockItemId} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === k ? { ...x, stockItemId: e.target.value } : x)))}>
            {raws.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
          <input aria-label={`Quantity per batch ${k + 1}`} className={field} inputMode="decimal" value={l.qty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === k ? { ...x, qty: e.target.value } : x)))} />
          <Button type="button" size="icon" variant="ghost" aria-label={`Remove raw material ${k + 1}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== k))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!raws.length} onClick={() => setLines((ls) => [...ls, { stockItemId: raws[0]!.id, qty: "" }])}>
          <Plus data-icon="inline-start" /> Raw material
        </Button>
        <Button disabled={pending || !lines.length} onClick={() => run(() => saveBomAction({ productId, name, batchSize: Number(batchSize), lines: lines.map((l) => ({ stockItemId: l.stockItemId, qty: Number(l.qty) })) }), () => setLines([]))}>
          Save formula
        </Button>
      </div>
    </div>
  );
}

export function BatchForm({ boms, finished, today }: { boms: Array<Opt & { productId: string }>; finished: Opt[]; today: string }) {
  const { pending, run } = useAct();
  const [v, setV] = useState({ bomId: boms[0]?.id ?? "", outputStockItemId: finished[0]?.id ?? "", colorName: "", qtyPlanned: "", plannedDate: today });
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
      <label className={lbl}>
        Formula
        <select className={field} value={v.bomId} onChange={(e) => setV({ ...v, bomId: e.target.value })}>
          {boms.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        Output item
        <select className={field} value={v.outputStockItemId} onChange={(e) => setV({ ...v, outputStockItemId: e.target.value })}>
          {finished.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        Color
        <input className={field} value={v.colorName} onChange={(e) => setV({ ...v, colorName: e.target.value })} />
      </label>
      <label className={lbl}>
        Planned quantity
        <input className={field} inputMode="decimal" value={v.qtyPlanned} onChange={(e) => setV({ ...v, qtyPlanned: e.target.value })} />
      </label>
      <label className={lbl}>
        Date
        <input type="date" className={field} value={v.plannedDate} onChange={(e) => setV({ ...v, plannedDate: e.target.value })} />
      </label>
      <div>
        <Button disabled={pending || !v.bomId || !v.qtyPlanned} onClick={() => run(() => planBatchAction({ ...v, productId: boms.find((b) => b.id === v.bomId)!.productId, qtyPlanned: Number(v.qtyPlanned), colorName: v.colorName || null }))}>
          Plan batch
        </Button>
      </div>
    </div>
  );
}

export function BatchButtons({ id, status, batchNo }: { id: string; status: string; batchNo: string }) {
  const { pending, run } = useAct();
  const [test, setTest] = useState("VISCOSITY");
  const [result, setResult] = useState("");
  const [out, setOut] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {status === "PLANNED" ? (
          <Button size="sm" disabled={pending} onClick={() => run(() => batchAction(id, { kind: "start" }))}>
            Start {batchNo}
          </Button>
        ) : null}
        {status !== "COMPLETED" && status !== "REJECTED" && status !== "CANCELLED" ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              const r = prompt("Reason");
              if (r) run(() => batchAction(id, { kind: "reject", reason: r }));
            }}
          >
            {status === "PLANNED" ? "Cancel" : "Reject"}
          </Button>
        ) : null}
      </div>
      {status === "IN_PROGRESS" || status === "QC" ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className={lbl}>
              QC test
              <select className={`${field} w-40`} value={test} onChange={(e) => setTest(e.target.value)}>
                <option value="VISCOSITY">Viscosity</option>
                <option value="COLOR_MATCH">Color match</option>
                <option value="DRYING_TIME">Drying time</option>
              </select>
            </label>
            <label className={lbl}>
              Result for {batchNo}
              <input className={`${field} w-36`} value={result} onChange={(e) => setResult(e.target.value)} />
            </label>
            <Button size="sm" variant="outline" disabled={pending || !result} onClick={() => run(() => batchAction(id, { kind: "qc", test, result, passed: true }), () => setResult(""))}>
              Pass
            </Button>
            <Button size="sm" variant="outline" disabled={pending || !result} onClick={() => run(() => batchAction(id, { kind: "qc", test, result, passed: false }), () => setResult(""))}>
              Fail
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className={lbl}>
              Output quantity for {batchNo}
              <input className={`${field} w-32`} inputMode="decimal" value={out} onChange={(e) => setOut(e.target.value)} />
            </label>
            <Button size="sm" disabled={pending || !out} onClick={() => run(() => batchAction(id, { kind: "complete", qtyProduced: Number(out) }))}>
              Complete batch
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
