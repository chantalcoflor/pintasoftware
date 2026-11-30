import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { LeadStatusSelect } from "@/modules/inbox/components/inbox-client";
import { LeadValueInput } from "@/modules/inbox/components/lead-value";
import { LEAD_STAGES } from "@/modules/inbox/rules";

export const metadata: Metadata = { title: "Leads" };

const TYPE_LABEL: Record<string, string> = { SITE_INSPECTION: "Inspection", QUOTATION: "Quotation", DEALER_APPLICATION: "Agent", CONTACT: "Contact", GENERAL: "General" };
const VIEWS = [
  ["board", "Pipeline"],
  ["list", "List"],
  ["sources", "Sources"],
] as const;

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ view?: string; type?: string }> }) {
  const { user } = await requireUser({ permission: "crm.view", path: "/engineering/leads" });
  const sp = await searchParams;
  const view = VIEWS.some(([k]) => k === sp.view) ? sp.view! : "board";
  const manage = can(user, "crm.manage");
  const leads = await db.lead.findMany({
    where: { deletedAt: null, ...(sp.type ? { type: sp.type as never } : {}) },
    orderBy: { createdAt: "desc" },
    take: 500,
    include: { assignedTo: { select: { name: true } }, conversations: { select: { id: true }, take: 1 } },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Leads</h1>
        <p className="text-sm text-muted-foreground">New → contacted → qualified → quoted → won or lost. Status changes reach the website automatically.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Lead views" className="flex gap-1 border-b">
          {VIEWS.map(([k, l]) => (
            <Link
              key={k}
              href={`?view=${k}${sp.type ? `&type=${sp.type}` : ""}`}
              aria-current={k === view ? "page" : undefined}
              className={cn("-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm", k === view ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
            >
              {l}
            </Link>
          ))}
        </nav>
        <form className="flex items-center gap-2">
          <input type="hidden" name="view" value={view} />
          <label className="text-sm">
            <span className="sr-only">Lead type</span>
            <select name="type" defaultValue={sp.type ?? ""} className="h-11 rounded-lg border border-input bg-transparent px-3 text-sm sm:h-9">
              <option value="">All types</option>
              {Object.entries(TYPE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="min-h-11 rounded-lg border px-3 text-sm hover:bg-muted sm:min-h-9">
            Show
          </button>
        </form>
      </div>

      {view === "board" ? (
        <div className="grid gap-3 overflow-x-auto pb-2 md:grid-cols-3 xl:grid-cols-6">
          {LEAD_STAGES.map((stage) => {
            const col = leads.filter((l) => l.status === stage);
            const value = col.reduce((s, l) => s + (l.valueCentavos ?? 0), 0);
            return (
              <section key={stage} aria-label={`${stage.toLowerCase()} leads`} className="min-w-56 space-y-2 rounded-xl bg-muted/40 p-2">
                <header className="flex items-baseline justify-between px-1">
                  <h2 className="text-sm font-semibold">
                    {stage.charAt(0) + stage.slice(1).toLowerCase()} <span className="text-muted-foreground">{col.length}</span>
                  </h2>
                  <span className="text-xs text-muted-foreground tabular-nums">{formatPHP(value)}</span>
                </header>
                <ul className="space-y-2">
                  {col.slice(0, 40).map((l) => (
                    <li key={l.id} className="space-y-1.5 rounded-lg border bg-card p-2 text-sm">
                      <p className="font-medium">
                        {l.conversations[0] ? (
                          <Link href={`/engineering/inbox?c=${l.conversations[0].id}`} className="underline-offset-2 hover:underline">
                            {l.name}
                          </Link>
                        ) : (
                          l.name
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {l.reference} · {TYPE_LABEL[l.type]} · {l.source.toLowerCase()}
                        {l.lostReason ? ` · ${l.lostReason}` : ""}
                      </p>
                      {manage ? (
                        <>
                          <LeadStatusSelect leadId={l.id} status={l.status} />
                          <LeadValueInput leadId={l.id} value={l.valueCentavos} name={l.name} />
                        </>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : view === "list" ? (
        <Card>
          <CardContent className="pt-6">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reference</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Assigned</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                  <TableHead>Received</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-medium">{l.reference}</TableCell>
                    <TableCell>{l.name}</TableCell>
                    <TableCell>{TYPE_LABEL[l.type]}</TableCell>
                    <TableCell>{l.source.toLowerCase()}</TableCell>
                    <TableCell>
                      <StatusBadge status={l.status === "QUOTED" || l.status === "QUALIFIED" ? "COMPUTED" : l.status === "LOST" ? "REJECTED" : l.status === "WON" ? "APPROVED" : "PENDING"} label={l.status.charAt(0) + l.status.slice(1).toLowerCase()} />
                    </TableCell>
                    <TableCell>{l.assignedTo?.name ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.valueCentavos ? formatPHP(l.valueCentavos) : "—"}</TableCell>
                    <TableCell>{formatManila(l.createdAt, "MMM d, yyyy")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : (
        <SourceReport leads={leads} />
      )}
    </div>
  );
}

function SourceReport({ leads }: { leads: Array<{ source: string; status: string; valueCentavos: number | null }> }) {
  const sources = [...new Set(leads.map((l) => l.source))].sort();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Where leads come from</CardTitle>
        <CardDescription>Website forms vs WhatsApp vs Messenger vs Viber vs email vs calls and agents.</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Source</TableHead>
              <TableHead className="text-right">Leads</TableHead>
              <TableHead className="text-right">Won</TableHead>
              <TableHead className="text-right">Win rate</TableHead>
              <TableHead className="text-right">Won value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sources.map((s) => {
              const all = leads.filter((l) => l.source === s);
              const won = all.filter((l) => l.status === "WON");
              const closed = all.filter((l) => l.status === "WON" || l.status === "LOST").length;
              return (
                <TableRow key={s}>
                  <TableCell className="font-medium">{s.charAt(0) + s.slice(1).toLowerCase().replace("_", "-")}</TableCell>
                  <TableCell className="text-right tabular-nums">{all.length}</TableCell>
                  <TableCell className="text-right tabular-nums">{won.length}</TableCell>
                  <TableCell className="text-right tabular-nums">{closed ? `${Math.round((won.length / closed) * 100)}%` : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPHP(won.reduce((x, l) => x + (l.valueCentavos ?? 0), 0))}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
