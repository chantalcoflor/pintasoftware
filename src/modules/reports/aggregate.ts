/** Pure helpers for reports (no database). Money stays in integer centavos. */

export type Row = Record<string, string | number | null>;

/** "2026-03" for a Manila calendar day "2026-03-14". */
export const monthOf = (ymd: string) => ymd.slice(0, 7);

/** Every month key from `from` to `to` inclusive, so charts show empty months too. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/** Sum numeric fields by a key, keeping first-seen order. */
export function groupSum<T>(items: readonly T[], key: (t: T) => string, fields: Record<string, (t: T) => number>): Array<{ key: string } & Record<string, number>> {
  const map = new Map<string, Record<string, number>>();
  for (const it of items) {
    const k = key(it);
    const acc = map.get(k) ?? Object.fromEntries(Object.keys(fields).map((f) => [f, 0]));
    for (const [f, get] of Object.entries(fields)) acc[f] = (acc[f] ?? 0) + get(it);
    map.set(k, acc);
  }
  return [...map.entries()].map(([k, v]) => ({ key: k, ...v }) as { key: string } & Record<string, number>);
}

export function countBy<T>(items: readonly T[], key: (t: T) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) m.set(key(it), (m.get(key(it)) ?? 0) + 1);
  return m;
}

/** Percentage with one decimal; 0 when the base is 0. */
export const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

/** Whole years between two Manila days. */
export function yearsBetween(fromYmd: string, toYmd: string) {
  const [fy, fm, fd] = fromYmd.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = toYmd.split("-").map(Number) as [number, number, number];
  return ty - fy - (tm < fm || (tm === fm && td < fd) ? 1 : 0);
}

export const TENURE_BANDS = ["Under 1 year", "1–3 years", "3–5 years", "5–10 years", "10+ years"] as const;
export function tenureBand(years: number): (typeof TENURE_BANDS)[number] {
  if (years < 1) return TENURE_BANDS[0];
  if (years < 3) return TENURE_BANDS[1];
  if (years < 5) return TENURE_BANDS[2];
  if (years < 10) return TENURE_BANDS[3];
  return TENURE_BANDS[4];
}

/** Turnover rate in percent: separations ÷ average of opening and closing headcount. */
export const turnoverRate = (separations: number, opening: number, closing: number) => pct(separations, (opening + closing) / 2);

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
}

/** Lead funnel: how many leads reached each stage (LOST counts at the stage it was lost from, unknown → NEW). */
export const FUNNEL = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON"] as const;
export function funnel(statuses: readonly string[]): Array<{ stage: string; reached: number }> {
  const rank = (s: string) => FUNNEL.indexOf(s as (typeof FUNNEL)[number]);
  return FUNNEL.map((stage, i) => ({ stage, reached: statuses.filter((s) => (s === "LOST" ? i === 0 : rank(s) >= i)).length }));
}

/** Margin of a job: contract minus costs, and the margin percent of the contract. */
export function margin(contract: number, costs: number) {
  const m = contract - costs;
  return { margin: m, marginPct: pct(m, contract) };
}

/** m² applied from a daily report's sqmDone JSON ([{ coat, sqm }]). */
export function sqmOf(sqmDone: unknown): number {
  if (!Array.isArray(sqmDone)) return 0;
  return sqmDone.reduce((a: number, c) => a + (Number((c as { sqm?: unknown }).sqm) || 0), 0);
}
