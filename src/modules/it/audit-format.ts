/** Keys whose values are pay figures; hidden from anyone without hr.viewSalary (IT never sees salaries). */
const MONEY_KEY = /salary|rate|pay|amount|basic|allowance|deduction|net|gross|centavo|wage|cola|bonus|loan|balance|total|debit|credit|cash/i;

export function maskSnapshot(value: unknown, canSeePay: boolean): string {
  if (value == null) return "";
  const json = JSON.stringify(value, (k, v: unknown) => (!canSeePay && k && MONEY_KEY.test(k) && (typeof v === "number" || typeof v === "string") ? "•••" : v));
  return json.length > 600 ? `${json.slice(0, 600)}…` : json;
}

export function csvCell(v: string) {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
