"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/permissions";
import { randomToken, sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { notify, usersWithRoles } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { requestMeta } from "@/lib/request";

import { jobForToken } from "./portal";

/** Creates (or replaces) the customer link for a job; the link is shown once. */
export async function createPortalLinkAction(jobId: string): Promise<{ ok: boolean; error?: string; url?: string }> {
  const { user } = await requirePermission("ops.manage");
  const token = randomToken(24);
  await db.jobOrder.update({ where: { id: z.string().min(5).parse(jobId) }, data: { portalTokenHash: sha256(token) } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "JobOrder", entityId: jobId, after: { portalLink: "created" } });
  revalidatePath(`/engineering/jobs/${jobId}`);
  return { ok: true, url: `${(process.env.APP_URL ?? "").replace(/\/+$/, "")}/portal/job/${token}` };
}

export async function revokePortalLinkAction(jobId: string): Promise<{ ok: boolean; message?: string }> {
  const { user } = await requirePermission("ops.manage");
  await db.jobOrder.update({ where: { id: jobId }, data: { portalTokenHash: null } });
  await audit({ actorId: user.id, action: "UPDATE", entity: "JobOrder", entityId: jobId, after: { portalLink: "revoked" } });
  revalidatePath(`/engineering/jobs/${jobId}`);
  return { ok: true, message: "The customer link no longer works." };
}

/** The customer signs off a finished job from the link (no login). */
export async function portalSignOffAction(token: string, name: string, agree: boolean): Promise<{ ok: boolean; error?: string; message?: string }> {
  const { ip } = await requestMeta();
  if (!(await rateLimit(`portal:${ip ?? "unknown"}`, 20, 60 * 60_000))) return { ok: false, error: "Too many tries. Please wait a while." };
  const job = await jobForToken(token);
  if (!job) return { ok: false, error: "This link is no longer valid. Please ask COVERALL for a new one." };
  if (job.status !== "DONE") return { ok: false, error: "You can sign off once the crew marks the job finished." };
  if (job.clientSignedOffAt) return { ok: false, error: "This job is already signed off." };
  const n = name.trim();
  if (n.length < 3 || n.length > 120) return { ok: false, error: "Type your full name." };
  if (!agree) return { ok: false, error: "Tick the box to confirm." };
  await db.jobOrder.update({ where: { id: job.id }, data: { clientSignedOffAt: new Date(), clientSignedOffName: n } });
  await audit({ actorId: null, action: "APPROVE", entity: "JobOrder", entityId: job.id, after: { clientSignOff: n, via: "portal" } });
  await notify(await usersWithRoles(["ENGINEERING"]), { kind: "JOB", title: `${job.number} signed off by the customer`, body: `${n} confirmed the work on ${job.title}.`, href: `/engineering/jobs/${job.id}` });
  return { ok: true, message: "Thank you! Your sign-off was recorded." };
}
