import type { Metadata } from "next";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { auditFilters, auditRows, maskSnapshot } from "@/modules/it/audit-query";

export const metadata: Metadata = { title: "Audit log" };

const PAGE = 100;
const field = "h-11 rounded-lg border border-input bg-background px-3 text-sm";

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user } = await requireUser({ permission: "audit.view", path: "/it/audit" });
  const sp = await searchParams;
  const f = auditFilters(sp);
  const page = Math.max(1, Number(sp.page) || 1);
  const [rows, actors, actions, entities] = await Promise.all([
    auditRows(f, PAGE + 1, (page - 1) * PAGE),
    db.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
    db.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" } }),
    db.auditLog.findMany({ distinct: ["entity"], select: { entity: true }, orderBy: { entity: "asc" } }),
  ]);
  const more = rows.length > PAGE;
  const shown = rows.slice(0, PAGE);
  const pay = can(user, "hr.viewSalary");
  const qs = (p: number) => {
    const u = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as Array<[string, string]>);
    if (p > 1) u.set("page", String(p));
    return u.toString();
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
          <p className="text-sm text-muted-foreground">Every change to HR, payroll, accounting and user data, sign-ins, exports and reads of sensitive fields. {pay ? "" : "Pay figures are hidden."}</p>
        </div>
        <a className={buttonVariants({ variant: "outline" })} href={`/api/it/audit?${qs(1)}`}>
          Export CSV
        </a>
      </div>
      <form className="flex flex-wrap items-end gap-2" aria-label="Filter the audit log">
        <label className="grid gap-1 text-xs text-muted-foreground">
          Who
          <select name="actor" defaultValue={f.actor ?? ""} className={field}>
            <option value="">Anyone</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name ?? a.email}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Action
          <select name="action" defaultValue={f.action ?? ""} className={field}>
            <option value="">Any</option>
            {actions.map((a) => (
              <option key={a.action}>{a.action}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Record type
          <select name="entity" defaultValue={f.entity ?? ""} className={field}>
            <option value="">Any</option>
            {entities.map((a) => (
              <option key={a.entity}>{a.entity}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          From
          <input type="date" name="from" defaultValue={f.from} className={field} />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          To
          <input type="date" name="to" defaultValue={f.to} className={field} />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Record id or IP
          <input name="q" defaultValue={f.q} className={`${field} w-40`} />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          Filter
        </button>
        <Link href="/it/audit" className={buttonVariants({ variant: "ghost" })}>
          Clear
        </Link>
      </form>
      <Card>
        <CardContent>
          {shown.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Who</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Record</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((r) => {
                  const sensitive = r.action === "READ_SENSITIVE";
                  const details = [maskSnapshot(r.before, pay) && `before ${maskSnapshot(r.before, pay)}`, maskSnapshot(r.after, pay) && `after ${maskSnapshot(r.after, pay)}`].filter(Boolean).join(" · ");
                  return (
                    <TableRow key={r.id} className={sensitive ? "bg-warning/10" : undefined}>
                      <TableCell className="whitespace-nowrap">{formatManila(r.at, "MMM d, h:mm:ss a")}</TableCell>
                      <TableCell>
                        {r.actor?.name ?? r.actor?.email ?? "system"}
                        {r.ip ? <span className="block text-xs text-muted-foreground">{r.ip}</span> : null}
                      </TableCell>
                      <TableCell className={sensitive ? "font-semibold text-warning" : undefined}>{sensitive ? "read sensitive" : r.action.toLowerCase().replace(/_/g, " ")}</TableCell>
                      <TableCell>
                        {r.entity}
                        {r.entityId ? <span className="block max-w-40 truncate text-xs text-muted-foreground">{r.entityId}</span> : null}
                      </TableCell>
                      <TableCell className="max-w-md text-xs break-all text-muted-foreground">{details}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing matches these filters.</p>
          )}
        </CardContent>
      </Card>
      <nav aria-label="Audit pages" className="flex justify-between">
        {page > 1 ? (
          <Link className={buttonVariants({ variant: "outline" })} href={`/it/audit?${qs(page - 1)}`}>
            Newer
          </Link>
        ) : (
          <span />
        )}
        {more ? (
          <Link className={buttonVariants({ variant: "outline" })} href={`/it/audit?${qs(page + 1)}`}>
            Older
          </Link>
        ) : null}
      </nav>
    </div>
  );
}
