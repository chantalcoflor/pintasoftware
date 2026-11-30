import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";

import { company } from "@/config/company";
import { formatManila } from "@/lib/dates";
import { formatAmount } from "@/lib/money";

import { DEFAULT_LAYOUT, DENOMINATIONS, cashBreakdown, mm, slotsFor, type PackLayout } from "./payslip-layout";

/** Everything a payslip shows. Amounts in centavos. */
export interface PayslipView {
  periodCode: string;
  periodLabel: string;
  periodStart: Date;
  periodEnd: Date;
  half: "A" | "B";
  payDate: Date;
  seq: number;
  employeeNo: string | null;
  lastName: string;
  firstName: string;
  name: string;
  position: string | null;
  department: string | null;
  payMethod: "CASH" | "BANK";
  mode: "LEGACY" | "COMPLIANT";
  lines: Array<{ code: string; label: string; kind: "EARNING" | "DEDUCTION" | "EMPLOYER"; amount: number; note?: string }>;
  gross: number;
  deductions: number;
  net: number;
  cashAdvanceBalance: number | null;
  loanBalances?: Array<{ label: string; balance: number }>;
  silBalance?: number | null;
  ytd?: { gross: number; tax: number; net: number } | null;
  draft?: boolean;
}

const BRAND = "#fd6600";
const INK = "#0b2131";
const GRAY = "#5b6b78";
const FRAME = "#d9dee3";
const TINT = "#fff3ea";
const ZEBRA = "#f6f7f9";

// Images and fonts as Buffers: react-pdf treats "C:\…" paths as URLs on Windows.
const asset = (...p: string[]) => readFileSync(join(/* turbopackIgnore: true */ process.cwd(), ...p));
const LOGO = { data: asset("public", "brand", "logo-horizontal.png"), format: "png" as const };
const FONT_DIR = ["node_modules", "@fontsource", "barlow-semi-condensed", "files"];
let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  const src = (w: number, style = "normal") =>
    `data:font/woff;base64,${asset(...FONT_DIR, `barlow-semi-condensed-latin-${w}-${style}.woff`).toString("base64")}`;
  Font.register({
    family: "Barlow",
    fonts: [
      { src: src(400), fontWeight: 400 },
      { src: src(500), fontWeight: 500 },
      { src: src(600), fontWeight: 600 },
      { src: src(700), fontWeight: 700 },
      { src: src(400, "italic"), fontWeight: 400, fontStyle: "italic" },
    ],
  });
  Font.registerHyphenationCallback((w) => [w]);
  fontsReady = true;
}

const amt = (c: number) => (c === 0 ? "-" : formatAmount(c));
const fullAddress = `${company.address.short} · ${company.contact.landlines[0]}`;

const s = StyleSheet.create({
  slip: { position: "absolute", borderWidth: 0.6, borderColor: FRAME, borderRadius: mm(2.2), overflow: "hidden", fontFamily: "Barlow", color: INK },
  spine: { position: "absolute", left: 0, top: 0, bottom: 0, width: mm(2.2), backgroundColor: BRAND },
  abs: { position: "absolute" },
  logo: { height: mm(8.2) },
  addr: { fontSize: 6.3, color: GRAY },
  title: { fontSize: 13, fontWeight: 700, textAlign: "right" },
  period: { fontSize: 7.2, fontWeight: 500, textAlign: "right" },
  payDate: { fontSize: 6.6, color: GRAY, textAlign: "right" },
  rule: { position: "absolute", height: 1.1, backgroundColor: BRAND },
  label: { fontSize: 5.9, color: GRAY },
  name: { fontSize: 8.2, fontWeight: 600 },
  value: { fontSize: 7.6, fontWeight: 500 },
  bar: { height: mm(4.6), backgroundColor: INK, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 3 },
  barText: { color: "#ffffff", fontSize: 6.8, fontWeight: 600 },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 3 },
  cellLabel: { width: "62%" },
  cellNote: { color: GRAY, width: "18%" },
  cellAmt: { width: "20%", textAlign: "right" },
  total: { flexDirection: "row", alignItems: "center", height: mm(3.6), paddingHorizontal: 3, borderTopWidth: 0.6, borderTopColor: INK },
  totalText: { fontSize: 7.3, fontWeight: 600 },
  band: { position: "absolute", backgroundColor: TINT, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  note: { fontSize: 6.4, color: GRAY },
  netBlock: { backgroundColor: BRAND, height: "100%", width: mm(58), flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 8 },
  // Text on orange is ink, not white: white on #fd6600 fails WCAG AA (AGENTS.md UI rules)
  netLabel: { fontSize: 7.4, fontWeight: 600, color: INK },
  netValue: { fontSize: 12.5, fontWeight: 700, color: INK },
  footer: { position: "absolute", fontSize: 5.4, fontStyle: "italic", color: GRAY, flexDirection: "row", justifyContent: "space-between" },
  watermark: { position: "absolute", fontSize: 22, fontWeight: 700, color: "#c0392b", opacity: 0.18, transform: "rotate(-14deg)" },
  cut: { position: "absolute", left: 0, right: 0, borderTopWidth: 0.4, borderTopColor: "#9aa5ae", borderStyle: "dashed" },
  cutLabel: { position: "absolute", left: mm(4), fontSize: 5.5, color: "#9aa5ae" },
});

/** Rows are 3.95 mm (up to 6 per table); longer tables shrink so 9+ lines still fit above the net band. */
const TABLE_ROOM_MM = 81 - 4.2 - 8.4 - 0.8 - 29.5 - 4.6 - 3.6;
function rowMetrics(n: number) {
  const h = Math.min(3.95, TABLE_ROOM_MM / Math.max(n, 1));
  const k = h / 3.95;
  return { height: mm(h), label: Math.max(5.6, 7.1 * k), note: Math.max(5.5, 6.1 * k) };
}

function Table({ title, lines, totalLabel, total, width, rows }: { title: string; lines: PayslipView["lines"]; totalLabel: string; total: number; width: number; rows: number }) {
  const m = rowMetrics(rows);
  return (
    <View style={{ width }}>
      <View style={s.bar}>
        <Text style={s.barText}>{title}</Text>
        <Text style={s.barText}>PHP</Text>
      </View>
      {lines.map((l, i) => (
        <View key={`${l.code}-${i}`} style={[s.row, { height: m.height }, i % 2 === 0 ? { backgroundColor: ZEBRA } : {}]}>
          <Text style={[s.cellLabel, { fontSize: m.label }]}>{l.label}</Text>
          <Text style={[s.cellNote, { fontSize: m.note }]}>{l.note ?? ""}</Text>
          <Text style={[s.cellAmt, { fontSize: m.label }]}>{amt(l.amount)}</Text>
        </View>
      ))}
      <View style={s.total}>
        <Text style={[s.totalText, { width: "80%" }]}>{totalLabel}</Text>
        <Text style={[s.cellAmt, s.totalText]}>{formatAmount(total)}</Text>
      </View>
    </View>
  );
}

/** One slip, 176 × 81 mm by default, absolutely positioned at (left, top). */
export function Slip({ p, left, top, width, height }: { p: PayslipView; left: number; top: number; width: number; height: number }) {
  const padL = mm(6);
  const padR = mm(5);
  const inner = width - padL - padR;
  const colW = (inner - mm(6)) / 2;
  const earnings = p.lines.filter((l) => l.kind === "EARNING" && (l.amount !== 0 || l.code === "BASIC"));
  const deductions = p.lines.filter((l) => l.kind === "DEDUCTION" && l.amount !== 0);
  // Two note lines (reference): leave and loan balances; payment method and YTD
  const notes = [
    [
      p.silBalance !== undefined && p.silBalance !== null ? `SIL balance ${p.silBalance} day(s)` : null,
      p.cashAdvanceBalance ? `Cash advance bal. ${formatAmount(p.cashAdvanceBalance)}` : null,
      ...(p.loanBalances ?? []).map((b) => `${b.label} bal. ${formatAmount(b.balance)}`),
    ]
      .filter(Boolean)
      .join(" · "),
    `Paid in ${p.payMethod === "BANK" ? "bank transfer" : "cash"}${p.ytd ? ` · YTD gross ${formatAmount(p.ytd.gross)} · YTD tax ${formatAmount(p.ytd.tax)}` : ""}`,
  ].filter(Boolean);
  const rows = Math.max(earnings.length, deductions.length);
  return (
    <View style={[s.slip, { left, top, width, height }]} wrap={false}>
      <View style={s.spine} />
      {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt */}
      <Image src={LOGO} style={[s.abs, s.logo, { left: padL, top: mm(4) }]} />
      <Text style={[s.abs, s.addr, { left: padL, top: mm(15.2) - 6 }]}>{fullAddress}</Text>
      <Text style={[s.abs, s.title, { right: padR, top: mm(8.6) - 11 }]}>PAYSLIP</Text>
      <Text style={[s.abs, s.period, { right: padR, top: mm(12.4) - 6.5 }]}>
        Pay period {formatManila(p.periodStart, "MMM d")} - {formatManila(p.periodEnd, "MMM d, yyyy")}
      </Text>
      <Text style={[s.abs, s.payDate, { right: padR, top: mm(15.4) - 6 }]}>
        Pay date {formatManila(p.payDate, "MMM d, yyyy")} · {p.half === "A" ? "1st" : "2nd"} cut-off
      </Text>
      <View style={[s.rule, { left: padL, width: inner, top: mm(17.6) }]} />
      {/* Employee strip: 36 / 18 / 23 / 23 % */}
      <View style={[s.abs, { left: padL, top: mm(21.4) - 5, width: inner, flexDirection: "row" }]}>
        {(
          [
            ["Employee", p.name, 0.36, true],
            ["Employee no.", p.employeeNo ?? "-", 0.18, false],
            ["Department", p.department ?? "-", 0.23, false],
            ["Position", p.position ?? "-", 0.23, false],
          ] as const
        ).map(([label, value, w, bold]) => (
          <View key={label} style={{ width: inner * w }}>
            <Text style={s.label}>{label}</Text>
            <Text style={[bold ? s.name : s.value, { marginTop: mm(3.8) - 7.5 }]}>{value}</Text>
          </View>
        ))}
      </View>
      <View style={[s.abs, { left: padL, top: mm(29.5), width: inner, flexDirection: "row", justifyContent: "space-between" }]}>
        <Table title="EARNINGS" lines={earnings} totalLabel="Gross salary" total={p.gross} width={colW} rows={rows} />
        <Table title="DEDUCTIONS" lines={deductions} totalLabel="Total deductions" total={p.deductions} width={colW} rows={rows} />
      </View>
      <View style={[s.band, { left: padL, width: inner, top: height - mm(4.2 + 8.4), height: mm(8.4) }]}>
        <View style={{ paddingLeft: 4, flexGrow: 1 }}>
          {notes.slice(0, 2).map((n) => (
            <Text key={n} style={s.note}>
              {n}
            </Text>
          ))}
        </View>
        <View style={s.netBlock}>
          <Text style={s.netLabel}>NET PAY</Text>
          <Text style={s.netValue}>PHP {formatAmount(p.net)}</Text>
        </View>
      </View>
      <View style={[s.footer, { left: padL, width: inner, top: height - mm(1.6) - 6 }]}>
        <Text>Confidential. Please check your payslip and report any concern to HR within 3 working days.</Text>
        <Text>
          Pinta · {p.periodCode} · {String(p.seq).padStart(4, "0")}
        </Text>
      </View>
      {p.draft ? <Text style={[s.watermark, { left: width * 0.18, top: height * 0.42 }]}>DRAFT - NOT FOR RELEASE</Text> : null}
    </View>
  );
}

function Pack({ slips, layout }: { slips: PayslipView[]; layout: PackLayout }) {
  const g = slotsFor(layout);
  const pages: PayslipView[][] = [];
  for (let i = 0; i < slips.length; i += layout.perPage) pages.push(slips.slice(i, i + layout.perPage));
  return (
    <Document title={`Pinta payslips ${slips[0]?.periodCode ?? ""}`} author={company.legalName} creator="Pinta" producer="Pinta">
      {pages.map((group, i) => (
        <Page key={i} size={[g.page.width, g.page.height]} style={{ position: "relative" }}>
          {g.cutLines.map((y) => (
            <View key={y} style={[s.cut, { top: y }]}>
              <Text style={[s.cutLabel, { top: 1 }]}>cut here</Text>
            </View>
          ))}
          {group.map((p, j) => (
            <Slip key={`${i}-${j}`} p={p} {...g.slips[j]!} />
          ))}
        </Page>
      ))}
    </Document>
  );
}

/** One payslip on its own page (the slip size, for email and self-service). */
export async function renderPayslip(p: PayslipView, layout: PackLayout = DEFAULT_LAYOUT): Promise<Buffer> {
  registerFonts();
  const w = mm(layout.slipWidthMm);
  const h = mm(layout.slipHeightMm);
  const pdf = await renderToBuffer(
    <Document title={`Pinta payslip ${p.periodCode} ${p.name}`} author={company.legalName} creator="Pinta" producer="Pinta">
      <Page size={[w, h]} style={{ position: "relative" }}>
        <Slip p={p} left={0} top={0} width={w} height={h} />
      </Page>
    </Document>,
  );
  return Buffer.from(pdf);
}

/** The print pack: 3 slips per A4 sheet (default), dashed cut lines. Print at 100% / actual size. */
export async function renderPrintPack(slips: PayslipView[], layout: PackLayout = DEFAULT_LAYOUT): Promise<Buffer> {
  registerFonts();
  return Buffer.from(await renderToBuffer(<Pack slips={slips} layout={layout} />));
}

const sheet = StyleSheet.create({
  page: { padding: 28, fontFamily: "Barlow", fontSize: 8.5, color: INK },
  h1: { fontSize: 13, fontWeight: 700 },
  sub: { color: GRAY, marginBottom: 10 },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: FRAME, minHeight: 22, alignItems: "center" },
  th: { fontWeight: 700, backgroundColor: ZEBRA },
});

/** Payroll release sheet: employees sign when they receive their envelope. */
export async function renderReleaseSheet(slips: PayslipView[], title: string): Promise<Buffer> {
  registerFonts();
  const cols = [
    ["No.", 36],
    ["Name", 190],
    ["Department", 110],
    ["Net pay", 90],
    ["Signature", 210],
    ["Date", 90],
  ] as const;
  const total = slips.reduce((x, p) => x + p.net, 0);
  return Buffer.from(
    await renderToBuffer(
      <Document title={`Pinta release sheet ${title}`} author={company.legalName}>
        <Page size="A4" orientation="landscape" style={sheet.page}>
          <Text style={sheet.h1}>Payroll release sheet · {title}</Text>
          <Text style={sheet.sub}>{company.legalName}</Text>
          <View style={[sheet.tr, sheet.th]} fixed>
            {cols.map(([h, w]) => (
              <Text key={h} style={{ width: w, paddingHorizontal: 4, textAlign: h === "Net pay" ? "right" : "left" }}>
                {h}
              </Text>
            ))}
          </View>
          {slips.map((p, i) => (
            <View key={i} style={sheet.tr} wrap={false}>
              <Text style={{ width: 36, paddingHorizontal: 4 }}>{i + 1}</Text>
              <Text style={{ width: 190, paddingHorizontal: 4 }}>{p.name}</Text>
              <Text style={{ width: 110, paddingHorizontal: 4 }}>{p.department ?? ""}</Text>
              <Text style={{ width: 90, paddingHorizontal: 4, textAlign: "right" }}>{formatAmount(p.net)}</Text>
              <Text style={{ width: 210 }} />
              <Text style={{ width: 90 }} />
            </View>
          ))}
          <View style={[sheet.tr, { borderBottomWidth: 0 }]}>
            <Text style={{ width: 336, paddingHorizontal: 4, fontWeight: 700 }}>Total ({slips.length})</Text>
            <Text style={{ width: 90, paddingHorizontal: 4, textAlign: "right", fontWeight: 700 }}>{formatAmount(total)}</Text>
          </View>
        </Page>
      </Document>,
    ),
  );
}

/** Cash payroll: bills per envelope and in total, so the exact notes go in each. */
export async function renderCashBreakdown(slips: PayslipView[], title: string): Promise<Buffer> {
  registerFonts();
  const rows = slips.map((p) => ({ p, b: cashBreakdown(p.net) }));
  const totals = Object.fromEntries(DENOMINATIONS.map((d) => [d, rows.reduce((x, r) => x + (r.b.bills[d] ?? 0), 0)]));
  const coins = rows.reduce((x, r) => x + r.b.coins, 0);
  const W = { name: 200, net: 80, d: 52, coins: 70 };
  return Buffer.from(
    await renderToBuffer(
      <Document title={`Pinta cash breakdown ${title}`} author={company.legalName}>
        <Page size="A4" orientation="landscape" style={sheet.page}>
          <Text style={sheet.h1}>Cash breakdown · {title}</Text>
          <Text style={sheet.sub}>Bills per envelope. Coins column includes centavos.</Text>
          <View style={[sheet.tr, sheet.th]} fixed>
            <Text style={{ width: W.name, paddingHorizontal: 4 }}>Name</Text>
            <Text style={{ width: W.net, textAlign: "right", paddingHorizontal: 4 }}>Net pay</Text>
            {DENOMINATIONS.map((d) => (
              <Text key={d} style={{ width: W.d, textAlign: "right", paddingHorizontal: 4 }}>
                {d / 100}
              </Text>
            ))}
            <Text style={{ width: W.coins, textAlign: "right", paddingHorizontal: 4 }}>Coins</Text>
          </View>
          {rows.map(({ p, b }, i) => (
            <View key={i} style={sheet.tr} wrap={false}>
              <Text style={{ width: W.name, paddingHorizontal: 4 }}>{p.name}</Text>
              <Text style={{ width: W.net, textAlign: "right", paddingHorizontal: 4 }}>{formatAmount(p.net)}</Text>
              {DENOMINATIONS.map((d) => (
                <Text key={d} style={{ width: W.d, textAlign: "right", paddingHorizontal: 4 }}>
                  {b.bills[d] || ""}
                </Text>
              ))}
              <Text style={{ width: W.coins, textAlign: "right", paddingHorizontal: 4 }}>{b.coins ? formatAmount(b.coins) : ""}</Text>
            </View>
          ))}
          <View style={[sheet.tr, { fontWeight: 700 }]}>
            <Text style={{ width: W.name, paddingHorizontal: 4 }}>Total</Text>
            <Text style={{ width: W.net, textAlign: "right", paddingHorizontal: 4 }}>{formatAmount(rows.reduce((x, r) => x + r.p.net, 0))}</Text>
            {DENOMINATIONS.map((d) => (
              <Text key={d} style={{ width: W.d, textAlign: "right", paddingHorizontal: 4 }}>
                {totals[d] || ""}
              </Text>
            ))}
            <Text style={{ width: W.coins, textAlign: "right", paddingHorizontal: 4 }}>{formatAmount(coins)}</Text>
          </View>
        </Page>
      </Document>,
    ),
  );
}
