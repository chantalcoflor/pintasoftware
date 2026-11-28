import "server-only";

import { db } from "@/lib/db";
import { env, isWebsiteApiConfigured } from "@/lib/env";

/**
 * Minimal client for the website's REST API (/api/v1, docs/crm-integration.md).
 * Writes go through the Outbox (kind WEBSITE_API) so a failure is retried later;
 * an immediate send is attempted right away.
 */

export interface WebsiteAnnouncement {
  enabled: boolean;
  text: string;
  /** Site path or https:// URL */
  href?: string | null;
}

export interface WebsiteRequest {
  method: "GET" | "PUT" | "PATCH" | "POST";
  path: string;
  body?: unknown;
}

export class WebsiteApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "WebsiteApiError";
  }
}

export { isWebsiteApiConfigured };

export async function websiteFetch<T = unknown>(req: WebsiteRequest): Promise<T> {
  if (!isWebsiteApiConfigured()) throw new WebsiteApiError("Website API is not configured", 0);
  const e = env();
  const base = e.WEBSITE_API_BASE!.replace(/\/+$/, "");
  const res = await fetch(`${base}${req.path}`, {
    method: req.method,
    headers: {
      Authorization: `Bearer ${e.WEBSITE_API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: req.body === undefined ? undefined : JSON.stringify(req.body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string } } | null)?.error;
    throw new WebsiteApiError(err?.message ?? `Website API ${res.status}`, res.status, err?.code);
  }
  return json as T;
}

/** Queue a website write in the Outbox and try to send it now. Returns the outbox id. */
export async function enqueueWebsiteRequest(
  req: WebsiteRequest,
  ref?: { type: string; id: string },
) {
  const row = await db.outbox.create({
    data: {
      kind: "WEBSITE_API",
      payload: req as object,
      refType: ref?.type ?? null,
      refId: ref?.id ?? null,
    },
  });
  await deliverWebsiteOutbox(row.id);
  return row.id;
}

const BACKOFF_MIN = [1, 5, 30, 120, 720];

/** Attempt one outbox row now; on failure schedule the next attempt with backoff. */
export async function deliverWebsiteOutbox(id: string): Promise<boolean> {
  const row = await db.outbox.findUnique({ where: { id } });
  if (!row || row.status === "SENT" || row.kind !== "WEBSITE_API") return false;
  try {
    await db.outbox.update({
      where: { id },
      data: { status: "SENDING", attempts: { increment: 1 } },
    });
    await websiteFetch(row.payload as unknown as WebsiteRequest);
    await db.outbox.update({
      where: { id },
      data: { status: "SENT", sentAt: new Date(), lastError: null },
    });
    return true;
  } catch (e) {
    const attempts = row.attempts + 1;
    const delay = BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)]!;
    const permanent = e instanceof WebsiteApiError && [400, 401, 403, 404, 422].includes(e.status);
    await db.outbox.update({
      where: { id },
      data: {
        status: permanent || attempts >= 6 ? "FAILED" : "PENDING",
        lastError: e instanceof Error ? e.message.slice(0, 500) : String(e),
        nextAttemptAt: new Date(Date.now() + delay * 60_000),
      },
    });
    return false;
  }
}

/** PUT /settings/announcement — the website's top banner. */
export function setWebsiteAnnouncement(
  value: WebsiteAnnouncement,
  ref?: { type: string; id: string },
) {
  return enqueueWebsiteRequest(
    {
      method: "PUT",
      path: "/settings/announcement",
      body: { enabled: value.enabled, text: value.text, href: value.href ?? null },
    },
    ref,
  );
}
