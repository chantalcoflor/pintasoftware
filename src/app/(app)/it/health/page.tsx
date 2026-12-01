import { statfs } from "node:fs/promises";

import type { Metadata } from "next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";

export const metadata: Metadata = { title: "System health" };

const when = (d: Date | null | undefined) => (d ? formatManila(d, "MMM d, h:mm a") : "never");
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;

async function pingDb() {
  const t0 = performance.now();
  try {
    await db.$queryRaw`SELECT 1`;
    return { dbOk: true, dbMs: Math.round(performance.now() - t0) };
  } catch {
    return { dbOk: false, dbMs: 0 };
  }
}

export default async function HealthPage() {
  await requireUser({ permission: "it.settings", path: "/it/health" });
  const { dbOk, dbMs } = await pingDb();
  const [runs, outbox, cursors, storage, errors, backup] = await Promise.all([
    db.jobRun.findMany({ orderBy: { startedAt: "desc" }, take: 200, distinct: ["name"] }),
    db.outbox.groupBy({ by: ["kind", "status"], _count: true }),
    db.syncCursor.findMany({ orderBy: { name: "asc" } }),
    db.upload.aggregate({ _sum: { size: true }, _count: true }),
    db.errorLog.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
    db.setting.findUnique({ where: { key: "ops.lastBackupAt" } }),
  ]);
  let disk: string | null = null;
  try {
    const s = await statfs(process.cwd());
    disk = `${mb(s.bavail * s.bsize)} free of ${mb(s.blocks * s.bsize)}`;
  } catch {
    disk = null;
  }
  const crons = [
    ["timekeeping.timesheets", "Timesheet generation (nightly)"],
    ["hr.daily", "HR reminders (daily)"],
    ["inbox", "Inbox: webhooks, outbox, SLA (every 5 min)"],
    ["website.sync", "Website re-sync (every 15 min)"],
    ["email.poll", "IMAP poll (every 2 min)"],
    ["website.catalog", "Catalog sync (nightly)"],
  ] as const;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">System health</h1>
        <p className="text-sm text-muted-foreground">Database, background jobs, queues, storage, backups and server errors.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ["Database", dbOk ? `OK · ${dbMs} ms` : "Not reachable"],
            ["Files stored", `${storage._count} · ${mb(storage._sum.size ?? 0)}`],
            ["Disk", disk ?? "—"],
            ["Last backup", backup?.value ? when(new Date(String(backup.value))) : "never (see docs/pinta/ops.md)"],
          ] as const
        ).map(([k, v]) => (
          <Card key={k} size="sm">
            <CardContent>
              <p className="text-xs text-muted-foreground">{k}</p>
              <p className={`font-semibold ${k === "Database" && !dbOk ? "text-danger" : ""}`}>{v}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Background jobs</CardTitle>
          <CardDescription>Last run of each job and sync.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Job</TableHead>
                <TableHead>Last run</TableHead>
                <TableHead>Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {crons.map(([k, label]) => {
                const r = runs.find((x) => x.name === k);
                return (
                  <TableRow key={k}>
                    <TableCell>{label}</TableCell>
                    <TableCell>{when(r?.finishedAt ?? r?.startedAt)}</TableCell>
                    <TableCell className={r?.ok === false ? "text-danger" : "text-muted-foreground"}>{r ? (r.ok === false ? (r.error ?? "failed") : "ok") : "—"}</TableCell>
                  </TableRow>
                );
              })}
              {cursors.map((c) => (
                <TableRow key={c.name}>
                  <TableCell>{c.name}</TableCell>
                  <TableCell>{when(c.lastSyncedAt)}</TableCell>
                  <TableCell className={c.lastError ? "text-danger" : "text-muted-foreground"}>{c.lastError ?? "ok"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Queues</CardTitle>
          <CardDescription>Outbox by kind and status. Retry failures on the Integrations page.</CardDescription>
        </CardHeader>
        <CardContent>
          {outbox.length ? (
            <ul className="text-sm">
              {outbox.map((o) => (
                <li key={`${o.kind}-${o.status}`}>
                  {o.kind.toLowerCase().replace("_", " ")} · {o.status.toLowerCase()}: {o._count}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Empty.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Server errors</CardTitle>
          <CardDescription>The last 200, with personal data stripped.</CardDescription>
        </CardHeader>
        <CardContent>
          {errors.length ? (
            <ul className="space-y-2 text-sm">
              {errors.map((e) => (
                <li key={e.id} className="rounded-lg border p-2">
                  <p className="font-medium text-danger">{e.message}</p>
                  <p className="text-xs text-muted-foreground">
                    {when(e.createdAt)} · {e.path ?? "—"} {e.requestId ? `· ${e.requestId}` : ""}
                  </p>
                  {e.stack ? (
                    <details>
                      <summary className="cursor-pointer text-xs">Stack</summary>
                      <pre className="mt-1 max-h-48 overflow-auto text-xs whitespace-pre-wrap">{e.stack}</pre>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No server errors recorded.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
