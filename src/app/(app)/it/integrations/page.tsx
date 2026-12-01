import { CheckCircle2, CircleDashed } from "lucide-react";
import type { Metadata } from "next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { env, isEmailConfigured, isImapConfigured, isMessengerConfigured, isViberConfigured, isWebsiteApiConfigured, isWebsiteWebhookConfigured, isWhatsAppConfigured } from "@/lib/env";
import { websiteFetch } from "@/lib/integrations/website/client";
import { RetryOutbox, RetryWebsiteOutbox, RunSync } from "@/modules/crm/components/ops-buttons";
import { IntegrationTests, SecretRow } from "@/modules/it/components/it-client";
import { secretStatus } from "@/modules/it/service";

export const metadata: Metadata = { title: "Integrations" };

const when = (d: Date | null | undefined) => (d ? formatManila(d, "MMM d, h:mm a") : "never");

export default async function IntegrationsPage() {
  await requireUser({ permission: "it.integrations", path: "/it/integrations" });
  const e = env();
  const base = e.APP_URL.replace(/\/+$/, "");
  const [hooks, cursors, failures, pending] = await Promise.all([
    Promise.all(["website", "whatsapp", "messenger", "viber"].map(async (p) => ({ p, last: await db.webhookInbox.findFirst({ where: { provider: p }, orderBy: { receivedAt: "desc" } }), errors: await db.webhookInbox.count({ where: { provider: p, processedAt: null, attempts: { gt: 0 } } }) }))),
    db.syncCursor.findMany({ orderBy: { name: "asc" } }),
    db.outbox.findMany({ where: { status: "FAILED" }, orderBy: { updatedAt: "desc" }, take: 30 }),
    db.outbox.count({ where: { status: "PENDING" } }),
  ]);
  const secrets = await secretStatus();
  let websiteOps: unknown = null;
  let websiteOpsError: string | null = null;
  if (isWebsiteApiConfigured()) {
    try {
      websiteOps = await websiteFetch({ method: "GET", path: "/ops/outbox?status=FAILED" });
    } catch (err) {
      websiteOpsError = err instanceof Error ? err.message : String(err);
    }
  }
  const channels: Array<[string, boolean, string]> = [
    ["Website webhooks", isWebsiteWebhookConfigured(), `${base}/api/integrations/website/webhook · set CRM_WEBHOOK_URL and CRM_WEBHOOK_SECRET on the website`],
    ["Website API (/api/v1)", isWebsiteApiConfigured(), "API key named “Pinta” with orders, leads, uploads, catalog, settings and ops scopes"],
    ["WhatsApp Business", isWhatsAppConfigured(), `${base}/api/integrations/whatsapp/webhook · subscribe to “messages”`],
    ["Messenger", isMessengerConfigured(), `${base}/api/integrations/messenger/webhook`],
    ["Viber bot", isViberConfigured(), `${base}/api/integrations/viber/webhook (set_webhook). New bots need Viber's commercial approval`],
    ["Email (SMTP replies)", isEmailConfigured(), e.SMTP_USER ?? "SMTP_USER / SMTP_PASSWORD (Gmail app password)"],
    ["Email (IMAP polling)", isImapConfigured(), e.IMAP_USER ?? "IMAP_USER / IMAP_PASSWORD, polled every 2 minutes"],
  ];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Integrations</h1>
        <p className="text-sm text-muted-foreground">The website and messaging channels. A channel without credentials is hidden from the inbox.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Connections</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y text-sm">
            {channels.map(([name, ok, hint]) => (
              <li key={name} className="flex items-start gap-3 py-2">
                {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Connected" /> : <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Not connected" />}
                <span>
                  <span className="font-medium">{name}</span> · {ok ? "connected" : "not connected"}
                  <span className="block text-xs break-all text-muted-foreground">{hint}</span>
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Credentials</CardTitle>
          <CardDescription>Stored encrypted (AES-256-GCM) and shown masked. A value set in the server environment always wins and can only be changed there.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="divide-y">
            {secrets.map((x) => (
              <SecretRow key={x.key} k={x.key} source={x.source} display={x.display} />
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Test connections</CardTitle>
        </CardHeader>
        <CardContent>
          <IntegrationTests />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Webhooks and sync</CardTitle>
            <CardDescription>Last event received per source, and the reconciliation cursors.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <RunSync what="events" />
            <RunSync what="website" />
            <RunSync what="catalog" />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Source</TableHead>
                <TableHead>Last received</TableHead>
                <TableHead>Event</TableHead>
                <TableHead className="text-right">Failing</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {hooks.map((h) => (
                <TableRow key={h.p}>
                  <TableCell className="font-medium capitalize">{h.p}</TableCell>
                  <TableCell>{when(h.last?.receivedAt)}</TableCell>
                  <TableCell>{h.last?.eventType ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{h.errors}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Sync</TableHead>
                <TableHead>Last run</TableHead>
                <TableHead>Problem</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cursors.length ? (
                cursors.map((c) => (
                  <TableRow key={c.name}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell>{when(c.lastSyncedAt)}</TableCell>
                    <TableCell className="text-xs text-danger">{c.lastError ?? ""}</TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={3} className="text-muted-foreground">
                    No sync has run yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Outbox</CardTitle>
          <CardDescription>{pending} waiting to retry. Failed sends below.</CardDescription>
        </CardHeader>
        <CardContent>
          {failures.length ? (
            <ul className="divide-y text-sm">
              {failures.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium">{f.kind === "WEBSITE_API" ? "Website" : f.kind === "CHANNEL_SEND" ? "Channel message" : "Email"}</span> · {f.attempts} attempt(s) · {when(f.updatedAt)}
                    <span className="block text-xs text-danger">{f.lastError}</span>
                  </span>
                  <RetryOutbox id={f.id} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No failures.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Website&apos;s own outbox</CardTitle>
          <CardDescription>Emails and CRM webhooks the website couldn&apos;t send (GET /api/v1/ops/outbox).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!isWebsiteApiConfigured() ? (
            <p className="text-sm text-muted-foreground">Connect the website API to see it.</p>
          ) : websiteOpsError ? (
            <p className="text-sm text-danger">{websiteOpsError}</p>
          ) : (
            <pre className="max-h-64 overflow-auto rounded-lg bg-muted p-3 text-xs">{JSON.stringify(websiteOps, null, 2)}</pre>
          )}
          {isWebsiteApiConfigured() ? (
            <div className="flex gap-2">
              <RetryWebsiteOutbox type="email" />
              <RetryWebsiteOutbox type="crm" />
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
