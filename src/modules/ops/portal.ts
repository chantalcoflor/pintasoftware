import "server-only";

import { db } from "@/lib/db";
import { sha256 } from "@/lib/crypto";

/** The job a customer link opens (token stored only as its SHA-256). */
export async function jobForToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  return db.jobOrder.findUnique({
    where: { portalTokenHash: sha256(token) },
    include: { customer: { select: { name: true } }, dailyReports: { orderBy: { date: "asc" }, select: { id: true, date: true, progressPct: true, sqmDone: true, weather: true, photos: true } }, warranty: true },
  });
}

/** Upload ids a portal link may show: photos from the job's daily reports. */
export function portalPhotoIds(reports: Array<{ photos: unknown }>) {
  return new Set(reports.flatMap((r) => (Array.isArray(r.photos) ? (r.photos as Array<{ uploadId?: string }>).map((p) => p.uploadId ?? "") : [])).filter(Boolean));
}
