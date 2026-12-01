import { db } from "@/lib/db";
import { isYmd, manilaStartOfDay } from "@/lib/dates";
import type { Prisma } from "@/generated/prisma/client";

export type AuditFilters = { actor?: string; action?: string; entity?: string; from?: string; to?: string; q?: string };

export function auditFilters(sp: Record<string, string | string[] | undefined>): AuditFilters {
  const one = (k: string) => {
    const v = sp[k];
    const s = (Array.isArray(v) ? v[0] : v)?.trim();
    return s ? s : undefined;
  };
  return { actor: one("actor"), action: one("action"), entity: one("entity"), from: one("from"), to: one("to"), q: one("q") };
}

export function auditWhere(f: AuditFilters): Prisma.AuditLogWhereInput {
  const at: Prisma.DateTimeFilter = {};
  if (f.from && isYmd(f.from)) at.gte = manilaStartOfDay(f.from);
  if (f.to && isYmd(f.to)) at.lt = new Date(manilaStartOfDay(f.to).getTime() + 86_400_000);
  return {
    ...(f.actor ? { actorId: f.actor } : {}),
    ...(f.action ? { action: f.action } : {}),
    ...(f.entity ? { entity: f.entity } : {}),
    ...(at.gte || at.lt ? { at } : {}),
    ...(f.q ? { OR: [{ entityId: { contains: f.q } }, { ip: { contains: f.q } }] } : {}),
  };
}

export function auditRows(f: AuditFilters, take: number, skip = 0) {
  return db.auditLog.findMany({ where: auditWhere(f), orderBy: { at: "desc" }, take, skip, include: { actor: { select: { name: true, email: true } } } });
}


export { csvCell, maskSnapshot } from "./audit-format";
