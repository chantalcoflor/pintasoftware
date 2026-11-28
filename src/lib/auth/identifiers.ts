/**
 * Employee numbers are year hired + 2-digit sequence ("202540"). Old leave records
 * use a 7-digit form with a 3-digit sequence ("2025040"); Pinta stores the 6-digit one.
 */
export function normalizeEmployeeNo(input: string): string {
  const v = input.trim();
  const seven = /^(\d{4})0(\d{2})$/.exec(v);
  return seven ? `${seven[1]}${seven[2]}` : v;
}

export type LoginIdentifier =
  | { kind: "email"; value: string }
  | { kind: "employeeNo"; value: string }
  | { kind: "username"; value: string };

export function classifyIdentifier(raw: string): LoginIdentifier {
  const v = raw.trim();
  if (v.includes("@")) return { kind: "email", value: v.toLowerCase() };
  if (/^\d{6,7}$/.test(v)) return { kind: "employeeNo", value: normalizeEmployeeNo(v) };
  return { kind: "username", value: v.toLowerCase() };
}
