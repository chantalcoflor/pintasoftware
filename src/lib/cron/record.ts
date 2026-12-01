import "server-only";

import { db } from "@/lib/db";

/** Run a background job and record it in JobRun so System health shows its last run. */
export async function recordJob<T extends object>(name: string, fn: () => Promise<T>): Promise<T> {
  const run = await db.jobRun.create({ data: { name } }).catch(() => null);
  try {
    const out = await fn();
    if (run) await db.jobRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: true, summary: JSON.stringify(out).slice(0, 2000) } }).catch(() => undefined);
    return out;
  } catch (e) {
    if (run) await db.jobRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 1000) } }).catch(() => undefined);
    throw e;
  }
}
