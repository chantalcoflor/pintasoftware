import "server-only";

import { db } from "@/lib/db";
import { manilaEndOfDay, manilaStartOfDay, type Ymd } from "@/lib/dates";

/** DateTime columns: the Manila days from..to. */
export const instantRange = (from: string, to: string) => ({ gte: manilaStartOfDay(from as Ymd), lte: manilaEndOfDay(to as Ymd) });
/** @db.Date columns (stored as UTC midnight). */
export const dateRange = (from: string, to: string) => ({ gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) });
export const ymdOf = (d: Date) => d.toISOString().slice(0, 10);
export const num = (v: unknown) => Number(v ?? 0) || 0;

export async function departmentNames() {
  const rows = await db.department.findMany({ select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}
