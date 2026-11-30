"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { deliverWebsiteOutbox, websiteFetch } from "@/lib/integrations/website/client";
import { deliverChannelOutbox } from "@/modules/inbox/service";

import { processPendingWebsiteEvents, reconcileWebsite, syncCatalog } from "./website";

export interface OpsResult {
  ok: boolean;
  message?: string;
  error?: string;
}

const done = (message: string): OpsResult => {
  revalidatePath("/it/integrations");
  return { ok: true, message };
};
const fail = (e: unknown): OpsResult => ({ ok: false, error: e instanceof Error ? e.message : "Something went wrong." });

export async function retryOutboxAction(outboxId: string): Promise<OpsResult> {
  const { user } = await requirePermission("it.integrations");
  try {
    const row = await db.outbox.update({ where: { id: z.string().min(1).max(40).parse(outboxId) }, data: { status: "PENDING", nextAttemptAt: new Date() } });
    const ok = row.kind === "WEBSITE_API" ? await deliverWebsiteOutbox(row.id) : row.kind === "CHANNEL_SEND" ? await deliverChannelOutbox(row.id) : false;
    await audit({ actorId: user.id, action: "UPDATE", entity: "Outbox", entityId: row.id, after: { retried: true, ok } });
    return ok ? done("Sent.") : { ok: false, error: (await db.outbox.findUnique({ where: { id: row.id } }))?.lastError ?? "Still failing." };
  } catch (e) {
    return fail(e);
  }
}

export async function retryWebsiteOutboxAction(type: "email" | "crm"): Promise<OpsResult> {
  const { user } = await requirePermission("it.integrations");
  try {
    await websiteFetch({ method: "POST", path: "/ops/outbox", body: { type: z.enum(["email", "crm"]).parse(type) } });
    await audit({ actorId: user.id, action: "UPDATE", entity: "WebsiteOutbox", entityId: type, after: { requeued: true } });
    return done(`The website re-queued its failed ${type} messages.`);
  } catch (e) {
    return fail(e);
  }
}

export async function runSyncAction(what: "website" | "catalog" | "events"): Promise<OpsResult> {
  const { user } = await requirePermission("it.integrations");
  try {
    const r = what === "website" ? await reconcileWebsite() : what === "catalog" ? await syncCatalog() : await processPendingWebsiteEvents(100);
    await audit({ actorId: user.id, action: "UPDATE", entity: "Sync", entityId: what, after: r });
    return done("skipped" in r && r.skipped ? "The website API isn't configured." : `Done: ${JSON.stringify(r)}`);
  } catch (e) {
    return fail(e);
  }
}
