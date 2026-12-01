/** Performance KPIs (pure). A position's template: [{ key, label, unit, target, lowerIsBetter? }]. */
export interface KpiTemplate {
  key: string;
  label: string;
  unit: string;
  target: number;
  lowerIsBetter?: boolean;
}
export interface KpiScore extends KpiTemplate {
  actual: number | null;
  rating: number | null;
}

/** Suggested KPIs for field applicators (the brief's examples); HR can edit per position. */
export const APPLICATOR_KPIS: KpiTemplate[] = [
  { key: "sqmPerDay", label: "Area applied per working day", unit: "m²", target: 60 },
  { key: "reworkRate", label: "Rework rate", unit: "%", target: 5, lowerIsBetter: true },
  { key: "safetyIncidents", label: "Safety incidents", unit: "count", target: 0, lowerIsBetter: true },
];
export const GENERAL_KPIS: KpiTemplate[] = [
  { key: "attendance", label: "Attendance (days present ÷ scheduled)", unit: "%", target: 97 },
  { key: "punctuality", label: "Days late", unit: "count", target: 2, lowerIsBetter: true },
];

/** 1–5 rating suggested from target and actual (HR can override). */
export function suggestRating(t: KpiTemplate, actual: number | null): number | null {
  if (actual === null || !Number.isFinite(actual)) return null;
  if (t.lowerIsBetter) {
    if (actual <= t.target) return actual === 0 || actual < t.target * 0.5 ? 5 : 4;
    const over = t.target === 0 ? actual : (actual - t.target) / t.target;
    return over <= 0.25 ? 3 : over <= 0.75 ? 2 : 1;
  }
  if (t.target <= 0) return 3;
  const r = actual / t.target;
  return r >= 1.15 ? 5 : r >= 1 ? 4 : r >= 0.85 ? 3 : r >= 0.7 ? 2 : 1;
}

/** Overall rating: average of the rated KPIs, rounded half-up to a whole 1–5. */
export function overallRating(scores: readonly KpiScore[]): number | null {
  const rated = scores.map((s) => s.rating).filter((r): r is number => typeof r === "number");
  if (!rated.length) return null;
  return Math.min(5, Math.max(1, Math.floor(rated.reduce((a, b) => a + b, 0) / rated.length + 0.5)));
}

/** Certificates a crew member lacks for a job (valid on the job's start day). */
export function missingCertifications(required: readonly string[], held: ReadonlyArray<{ certification: string; expiresOn: Date | null }>, onDay: Date): string[] {
  return required.filter((c) => !held.some((h) => h.certification === c && (!h.expiresOn || h.expiresOn >= onDay)));
}

export const CERTIFICATIONS = [
  ["WORKING_AT_HEIGHTS", "Working at heights"],
  ["CONFINED_SPACE", "Confined space entry (tank lining)"],
  ["SAFETY_ORIENTATION", "Basic occupational safety (BOSH / safety orientation)"],
  ["FIRST_AID", "First aid"],
  ["SPRAY_EQUIPMENT", "Spray equipment operation"],
] as const;
export const certLabel = (k: string) => CERTIFICATIONS.find(([c]) => c === k)?.[1] ?? k.toLowerCase().replace(/_/g, " ");
