import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";

import { company } from "@/config/company";
import { formatManila } from "@/lib/dates";
import { formatAmount } from "@/lib/money";

// A Buffer, not a path: react-pdf reads "C:\…" paths as URLs on Windows.
const LOGO = { data: readFileSync(join(/* turbopackIgnore: true */ process.cwd(), "public", "brand", "logo-horizontal.png")), format: "png" as const };
const INK = "#0b2131";
const GRAY = "#5b6b78";
const BRAND = "#fd6600";

const s = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 56, paddingHorizontal: 44, fontSize: 9.5, fontFamily: "Helvetica", color: INK, lineHeight: 1.45 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderBottomWidth: 1.2, borderBottomColor: BRAND, paddingBottom: 8, marginBottom: 16 },
  logo: { height: 30 },
  headText: { fontSize: 7.5, color: GRAY, textAlign: "right" },
  title: { fontSize: 15, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  muted: { color: GRAY },
  row2: { flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  box: { width: "48%" },
  label: { fontSize: 7.5, color: GRAY, textTransform: "uppercase", marginBottom: 1 },
  th: { flexDirection: "row", backgroundColor: INK, color: "#ffffff", fontFamily: "Helvetica-Bold", paddingVertical: 4, paddingHorizontal: 4, fontSize: 8.5 },
  tr: { flexDirection: "row", paddingVertical: 4, paddingHorizontal: 4, borderBottomWidth: 0.5, borderBottomColor: "#d9dee3" },
  totals: { marginTop: 8, marginLeft: "55%" },
  tline: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  grand: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, marginTop: 2, borderTopWidth: 1, borderTopColor: INK, fontFamily: "Helvetica-Bold", fontSize: 11 },
  h2: { fontFamily: "Helvetica-Bold", fontSize: 10.5, marginTop: 12, marginBottom: 4 },
  sign: { flexDirection: "row", justifyContent: "space-between", marginTop: 36 },
  signLine: { width: "42%", borderTopWidth: 0.8, borderTopColor: INK, paddingTop: 3 },
  footer: { position: "absolute", bottom: 24, left: 44, right: 44, fontSize: 7, color: GRAY, flexDirection: "row", justifyContent: "space-between" },
});

function Letterhead() {
  return (
    <View style={s.head} fixed>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt */}
      <Image src={LOGO} style={s.logo} />
      <View>
        <Text style={s.headText}>{company.legalName}</Text>
        <Text style={s.headText}>{company.address.full}</Text>
        <Text style={s.headText}>
          {company.contact.landlines.join(" · ")} · {company.contact.mobiles[0]}
        </Text>
        <Text style={s.headText}>{company.contact.email}</Text>
      </View>
    </View>
  );
}

function Footer({ ref: r }: { ref: string }) {
  return (
    <View style={s.footer} fixed>
      <Text>{company.productTagline}</Text>
      <Text render={({ pageNumber, totalPages }) => `${r} · page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

const peso = (c: number) => `PHP ${formatAmount(c)}`;

export interface QuotationView {
  number: string;
  issueDate: Date;
  validUntil: Date;
  customer: { name: string; company?: string | null; address?: string | null; phone?: string | null; email?: string | null };
  project?: string | null;
  lines: Array<{ description: string; colorName?: string | null; quantity: number; unit: string; unitPriceCentavos: number; lineTotalCentavos: number }>;
  subtotalCentavos: number;
  discountCentavos: number;
  vatMode: "INCLUSIVE" | "EXCLUSIVE";
  vatRateBps: number;
  vatCentavos: number;
  totalCentavos: number;
  terms?: string | null;
  notes?: string | null;
  preparedBy?: string | null;
}

export async function renderQuotationPdf(q: QuotationView) {
  const cols = [0.46, 0.12, 0.1, 0.16, 0.16];
  return Buffer.from(
    await renderToBuffer(
      <Document title={`Quotation ${q.number}`} author={company.legalName} creator="Pinta">
        <Page size="A4" style={s.page}>
          <Letterhead />
          <Text style={s.title}>QUOTATION</Text>
          <Text style={s.muted}>
            {q.number} · issued {formatManila(q.issueDate, "MMMM d, yyyy")} · valid until {formatManila(q.validUntil, "MMMM d, yyyy")}
          </Text>
          <View style={[s.row2, { marginTop: 12 }]}>
            <View style={s.box}>
              <Text style={s.label}>Prepared for</Text>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>{q.customer.name}</Text>
              {q.customer.company ? <Text>{q.customer.company}</Text> : null}
              {q.customer.address ? <Text>{q.customer.address}</Text> : null}
              <Text style={s.muted}>{[q.customer.phone, q.customer.email].filter(Boolean).join(" · ")}</Text>
            </View>
            <View style={s.box}>
              <Text style={s.label}>Project</Text>
              <Text>{q.project ?? "—"}</Text>
            </View>
          </View>
          <View style={s.th}>
            {["Description", "Qty", "Unit", "Unit price", "Amount"].map((h, i) => (
              <Text key={h} style={{ width: `${cols[i]! * 100}%`, textAlign: i ? "right" : "left" }}>
                {h}
              </Text>
            ))}
          </View>
          {q.lines.map((l, i) => (
            <View key={i} style={s.tr} wrap={false}>
              <Text style={{ width: "46%" }}>
                {l.description}
                {l.colorName ? ` (${l.colorName})` : ""}
              </Text>
              <Text style={{ width: "12%", textAlign: "right" }}>{l.quantity}</Text>
              <Text style={{ width: "10%", textAlign: "right" }}>{l.unit}</Text>
              <Text style={{ width: "16%", textAlign: "right" }}>{formatAmount(l.unitPriceCentavos)}</Text>
              <Text style={{ width: "16%", textAlign: "right" }}>{formatAmount(l.lineTotalCentavos)}</Text>
            </View>
          ))}
          <View style={s.totals} wrap={false}>
            <View style={s.tline}>
              <Text>Subtotal</Text>
              <Text>{peso(q.subtotalCentavos)}</Text>
            </View>
            {q.discountCentavos ? (
              <View style={s.tline}>
                <Text>Discount</Text>
                <Text>− {peso(q.discountCentavos)}</Text>
              </View>
            ) : null}
            <View style={s.tline}>
              <Text>
                VAT {q.vatRateBps / 100}% ({q.vatMode === "INCLUSIVE" ? "included" : "added"})
              </Text>
              <Text>{peso(q.vatCentavos)}</Text>
            </View>
            <View style={s.grand}>
              <Text>Total</Text>
              <Text>{peso(q.totalCentavos)}</Text>
            </View>
          </View>
          {q.notes ? (
            <>
              <Text style={s.h2}>Notes</Text>
              <Text>{q.notes}</Text>
            </>
          ) : null}
          <Text style={s.h2}>Terms</Text>
          <Text>{q.terms ?? DEFAULT_TERMS}</Text>
          <View style={s.sign} wrap={false}>
            <View style={s.signLine}>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>{q.preparedBy ?? "Engineering"}</Text>
              <Text style={s.muted}>Prepared by, {company.legalName}</Text>
            </View>
            <View style={s.signLine}>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>Conforme</Text>
              <Text style={s.muted}>Customer signature over printed name / date</Text>
            </View>
          </View>
          <Footer ref={q.number} />
        </Page>
      </Document>,
    ),
  );
}

export const DEFAULT_TERMS = [
  "[CONFIRM] Payment terms: 50% down payment on mobilization, balance upon completion.",
  "Prices are based on the measured area and may change if the actual area differs.",
  "Surface preparation as described; repairs of structural defects are not included unless listed.",
  "Warranty per paint system as stated in the job completion certificate.",
].join("\n");

export interface InspectionView {
  number: string;
  scheduledAt: Date | null;
  customer: string;
  address: string;
  engineer: string | null;
  surfaceType: string | null;
  areaSqm: number | null;
  checklist: Array<{ item: string; ok: boolean; note?: string }>;
  findings: string | null;
  moistureNotes: string | null;
  recommendation: string | null;
  paintSystem: Array<{ productCode: string; role: string; coats: number }>;
  photos: Array<{ data: Buffer; format: "png" | "jpg"; caption?: string }>;
  signature: { data: Buffer; format: "png" | "jpg" } | null;
}

export async function renderInspectionPdf(v: InspectionView) {
  return Buffer.from(
    await renderToBuffer(
      <Document title={`Inspection report ${v.number}`} author={company.legalName} creator="Pinta">
        <Page size="A4" style={s.page}>
          <Letterhead />
          <Text style={s.title}>SITE INSPECTION REPORT</Text>
          <Text style={s.muted}>
            {v.number}
            {v.scheduledAt ? ` · ${formatManila(v.scheduledAt, "MMMM d, yyyy h:mm a")}` : ""}
            {v.engineer ? ` · ${v.engineer}` : ""}
          </Text>
          <View style={[s.row2, { marginTop: 12 }]}>
            <View style={s.box}>
              <Text style={s.label}>Customer</Text>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>{v.customer}</Text>
              <Text>{v.address}</Text>
            </View>
            <View style={s.box}>
              <Text style={s.label}>Surface</Text>
              <Text>
                {v.surfaceType ?? "—"}
                {v.areaSqm ? ` · ${v.areaSqm} m²` : ""}
              </Text>
            </View>
          </View>
          <Text style={s.h2}>Condition</Text>
          {v.checklist.map((c, i) => (
            <Text key={i}>
              {c.ok ? "OK" : "ATTENTION"} · {c.item}
              {c.note ? `: ${c.note}` : ""}
            </Text>
          ))}
          {v.findings ? (
            <>
              <Text style={s.h2}>Findings</Text>
              <Text>{v.findings}</Text>
            </>
          ) : null}
          {v.moistureNotes ? (
            <>
              <Text style={s.h2}>Moisture, cracks and rust</Text>
              <Text>{v.moistureNotes}</Text>
            </>
          ) : null}
          <Text style={s.h2}>Recommended paint system</Text>
          {v.paintSystem.length ? v.paintSystem.map((p, i) => <Text key={i}>{`${i + 1}. ${p.productCode} · ${p.role.replace(/_/g, " ").toLowerCase()} · ${p.coats} coat(s)`}</Text>) : <Text>—</Text>}
          {v.recommendation ? <Text style={{ marginTop: 4 }}>{v.recommendation}</Text> : null}
          {v.photos.length ? (
            <>
              <Text style={s.h2}>Photos</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {v.photos.slice(0, 8).map((p, i) => (
                  <View key={i} style={{ width: "48%" }} wrap={false}>
                    {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt */}
                    <Image src={{ data: p.data, format: p.format }} style={{ width: "100%", maxHeight: 180, objectFit: "cover" }} />
                    {p.caption ? <Text style={s.muted}>{p.caption}</Text> : null}
                  </View>
                ))}
              </View>
            </>
          ) : null}
          <View style={s.sign} wrap={false}>
            <View style={s.signLine}>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>{v.engineer ?? "Engineer"}</Text>
              <Text style={s.muted}>Inspected by</Text>
            </View>
            <View style={s.signLine}>
              {v.signature ? (
                // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt
                <Image src={v.signature} style={{ height: 40, marginBottom: 2 }} />
              ) : null}
              <Text style={s.muted}>Customer signature</Text>
            </View>
          </View>
          <Footer ref={v.number} />
        </Page>
      </Document>,
    ),
  );
}

export interface PoView {
  number: string;
  orderDate: Date;
  expectedDate: Date | null;
  supplier: { name: string; address?: string | null; phone?: string | null; email?: string | null };
  lines: Array<{ name: string; sku: string; qty: number; unit: string; unitCostCentavos: number; lineTotalCentavos: number }>;
  subtotalCentavos: number;
  vatCentavos: number;
  totalCentavos: number;
  notes: string | null;
  approvedBy: string | null;
}

export async function renderPoPdf(p: PoView) {
  return Buffer.from(
    await renderToBuffer(
      <Document title={`Purchase order ${p.number}`} author={company.legalName} creator="Pinta">
        <Page size="A4" style={s.page}>
          <Letterhead />
          <Text style={s.title}>PURCHASE ORDER</Text>
          <Text style={s.muted}>
            {p.number} · {formatManila(p.orderDate, "MMMM d, yyyy")}
            {p.expectedDate ? ` · deliver by ${formatManila(p.expectedDate, "MMMM d, yyyy")}` : ""}
          </Text>
          <View style={[s.row2, { marginTop: 12 }]}>
            <View style={s.box}>
              <Text style={s.label}>Supplier</Text>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>{p.supplier.name}</Text>
              {p.supplier.address ? <Text>{p.supplier.address}</Text> : null}
              <Text style={s.muted}>{[p.supplier.phone, p.supplier.email].filter(Boolean).join(" · ")}</Text>
            </View>
            <View style={s.box}>
              <Text style={s.label}>Deliver to</Text>
              <Text>{company.address.full}</Text>
            </View>
          </View>
          <View style={s.th}>
            <Text style={{ width: "50%" }}>Item</Text>
            <Text style={{ width: "14%", textAlign: "right" }}>Qty</Text>
            <Text style={{ width: "18%", textAlign: "right" }}>Unit cost</Text>
            <Text style={{ width: "18%", textAlign: "right" }}>Amount</Text>
          </View>
          {p.lines.map((l, i) => (
            <View key={i} style={s.tr} wrap={false}>
              <Text style={{ width: "50%" }}>
                {l.name} <Text style={s.muted}>{l.sku}</Text>
              </Text>
              <Text style={{ width: "14%", textAlign: "right" }}>
                {l.qty} {l.unit}
              </Text>
              <Text style={{ width: "18%", textAlign: "right" }}>{formatAmount(l.unitCostCentavos)}</Text>
              <Text style={{ width: "18%", textAlign: "right" }}>{formatAmount(l.lineTotalCentavos)}</Text>
            </View>
          ))}
          <View style={s.totals}>
            <View style={s.tline}>
              <Text>Subtotal</Text>
              <Text>{peso(p.subtotalCentavos)}</Text>
            </View>
            <View style={s.tline}>
              <Text>VAT</Text>
              <Text>{peso(p.vatCentavos)}</Text>
            </View>
            <View style={s.grand}>
              <Text>Total</Text>
              <Text>{peso(p.totalCentavos)}</Text>
            </View>
          </View>
          {p.notes ? <Text style={{ marginTop: 10 }}>{p.notes}</Text> : null}
          <View style={s.sign}>
            <View style={s.signLine}>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>{p.approvedBy ?? "—"}</Text>
              <Text style={s.muted}>Approved by</Text>
            </View>
          </View>
          <Footer ref={p.number} />
        </Page>
      </Document>,
    ),
  );
}
