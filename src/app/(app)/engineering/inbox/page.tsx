import { AlertTriangle, ArrowLeft, Paperclip, Settings } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { company } from "@/config/company";
import { can, requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  AutoRefresh,
  BookInspection,
  Composer,
  LeadStatusSelect,
  LogCallDialog,
  MarkRead,
  MergeButton,
  TagEditor,
  ThreadControls,
  fieldCls,
} from "@/modules/inbox/components/inbox-client";
import { CHANNEL_LABEL, FILTERS, agents as listAgents, counts, getThread, listConversations } from "@/modules/inbox/queries";
import { windowLabel } from "@/modules/inbox/rules";

export const metadata: Metadata = { title: "Inbox" };

type Search = { c?: string; f?: string; ch?: string; t?: string; q?: string };

const CHANNEL_TONE: Record<string, string> = {
  WEBSITE_FORM: "bg-primary/15 text-orange-800 dark:text-orange-300",
  WHATSAPP: "bg-success/15 text-success",
  MESSENGER: "bg-info/15 text-info",
  VIBER: "bg-purple-500/15 text-purple-700 dark:text-purple-300",
  EMAIL: "bg-muted text-foreground",
  PHONE: "bg-muted text-foreground",
};

function ChannelChip({ channel }: { channel: string }) {
  return <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", CHANNEL_TONE[channel] ?? "bg-muted")}>{CHANNEL_LABEL[channel] ?? channel}</span>;
}

function qs(base: Search, patch: Partial<Search>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...base, ...patch })) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "?";
}

export default async function InboxPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { user } = await requireUser({ permission: "inbox.view", path: "/engineering/inbox" });
  const sp = await searchParams;
  const reply = can(user, "inbox.reply");
  const [list, n, agents] = await Promise.all([listConversations(user.id, { filter: sp.f, channel: sp.ch, leadType: sp.t, q: sp.q }), counts(user.id), listAgents()]);
  const thread = sp.c ? await getThread(sp.c, user.id) : null;
  const filter = sp.f ?? "open";

  return (
    <div className="space-y-4">
      <AutoRefresh />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Inbox</h1>
          <p className="text-sm text-muted-foreground">Website forms, email, WhatsApp, Messenger, Viber and calls in one place. Replies go out on the customer&apos;s channel.</p>
        </div>
        <div className="flex gap-2">
          {reply ? <LogCallDialog /> : null}
          <Button variant="ghost" size="icon" aria-label="Inbox settings" render={<Link href="/engineering/inbox/settings" />}>
            <Settings />
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)_300px]">
        {/* List */}
        <section aria-label="Conversations" className={cn("space-y-3", thread && "hidden lg:block")}>
          <nav aria-label="Inbox filters" className="flex flex-wrap gap-1">
            {FILTERS.map(([k, label]) => (
              <Link
                key={k}
                href={qs(sp, { f: k, c: undefined })}
                aria-current={k === filter ? "page" : undefined}
                className={cn("min-h-9 rounded-full border px-3 py-1.5 text-xs", k === filter ? "border-primary bg-primary/10 font-medium" : "text-muted-foreground hover:bg-muted")}
              >
                {label}
                {k === "unassigned" ? ` ${n.unassigned}` : k === "mine" ? ` ${n.mine}` : k === "open" ? ` ${n.open}` : ""}
              </Link>
            ))}
          </nav>
          <form className="grid grid-cols-2 gap-2">
            <input type="hidden" name="f" value={filter} />
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Search name, number, text" aria-label="Search conversations" className={`${fieldCls} col-span-2`} />
            <select name="ch" defaultValue={sp.ch ?? ""} aria-label="Channel" className={fieldCls}>
              <option value="">All channels</option>
              {Object.entries(CHANNEL_LABEL)
                .filter(([k]) => k !== "INTERNAL_NOTE" && k !== "SMS")
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
            <select name="t" defaultValue={sp.t ?? ""} aria-label="Lead type" className={fieldCls}>
              <option value="">All inquiries</option>
              <option value="SITE_INSPECTION">Inspection</option>
              <option value="QUOTATION">Quotation</option>
              <option value="DEALER_APPLICATION">Agent application</option>
              <option value="CONTACT">Contact</option>
              <option value="GENERAL">General</option>
            </select>
            <Button type="submit" variant="outline" className="col-span-2">
              Filter
            </Button>
          </form>
          <ul className="divide-y rounded-xl border bg-card">
            {list.length ? (
              list.map((c) => (
                <li key={c.id}>
                  <Link href={qs(sp, { c: c.id })} aria-current={c.id === sp.c ? "true" : undefined} className={cn("block space-y-1 px-3 py-2.5 hover:bg-muted/60", c.id === sp.c && "bg-muted")}>
                    <span className="flex items-center gap-2">
                      <ChannelChip channel={c.channel} />
                      <span className={cn("truncate text-sm", c.unread ? "font-semibold" : "font-medium")}>{c.name}</span>
                      {c.unread ? <span className="ml-auto rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{c.unread}</span> : <span className="ml-auto text-[11px] text-muted-foreground">{formatManila(c.lastAt, "MMM d")}</span>}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{c.preview || c.subject || "—"}</span>
                    <span className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      {c.reference ? <span>{c.reference}</span> : null}
                      <span>{c.assignee ?? "Unassigned"}</span>
                      {c.overdue ? (
                        <span className="inline-flex items-center gap-1 font-medium text-danger">
                          <AlertTriangle className="size-3" aria-hidden /> Overdue
                        </span>
                      ) : c.dueAt ? (
                        <span>reply by {formatManila(c.dueAt, "MMM d h:mm a")}</span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              ))
            ) : (
              <li className="p-6 text-center text-sm text-muted-foreground">No conversations here.</li>
            )}
          </ul>
        </section>

        {/* Thread */}
        <section aria-label="Conversation" className={cn("min-w-0", !thread && "hidden lg:block")}>
          {thread ? <Thread t={thread} sp={sp} reply={reply} agents={agents} /> : <div className="flex h-64 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">Pick a conversation.</div>}
        </section>

        {/* Customer */}
        {thread?.c.customer ? (
          <aside aria-label="Customer" className="space-y-3 lg:col-span-2 xl:col-span-1">
            <CustomerPanel t={thread} />
          </aside>
        ) : null}
      </div>
    </div>
  );
}

async function Thread({ t, sp, reply, agents }: { t: NonNullable<Awaited<ReturnType<typeof getThread>>>; sp: Search; reply: boolean; agents: Array<{ id: string; name: string | null }> }) {
  const c = t.c;
  const [canned, templates, products] = await Promise.all([
    db.cannedReply.findMany({ orderBy: { title: "asc" } }),
    db.whatsAppTemplate.findMany({ where: { status: "APPROVED" }, orderBy: { name: "asc" } }),
    db.product.findMany({ where: { isActive: true, code: { not: null } }, orderBy: { name: "asc" }, take: 60, select: { code: true, name: true } }),
  ]);
  const site = company.contact.website.replace(/\/+$/, "");
  const assistantOn = (await db.setting.findUnique({ where: { key: "assistant.enabled" } }))?.value === true;
  const first = (c.customer?.name ?? "").split(/[ ,]/).find(Boolean) ?? "";
  return (
    <div className="space-y-3">
      <MarkRead id={c.id} unread={c.unreadCount} />
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-card p-3">
        <div className="min-w-0">
          <Link href={qs(sp, { c: undefined })} className="mb-1 inline-flex min-h-9 items-center gap-1 text-xs text-muted-foreground lg:hidden">
            <ArrowLeft className="size-3" aria-hidden /> All conversations
          </Link>
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            <ChannelChip channel={c.channel} /> {c.customer?.name ?? "Unknown"}
          </h2>
          <p className="text-xs text-muted-foreground">
            {c.subject ?? ""} {c.lead ? `· ${c.lead.reference}` : ""} · <StatusBadge status={c.status} />
            {c.firstResponseDueAt && !c.firstRespondedAt ? ` · first reply due ${formatManila(c.firstResponseDueAt, "MMM d, h:mm a")}` : ""}
          </p>
          {t.typingBy ? <p className="text-xs text-info">{t.typingBy} is replying…</p> : null}
        </div>
        {reply ? <ThreadControls id={c.id} status={c.status} assigneeId={c.assignedTo?.id ?? null} agents={agents} /> : <p className="text-xs text-muted-foreground">Read only</p>}
      </div>
      <ol className="space-y-2" aria-label="Messages">
        {c.messages.map((m) => {
          const files = (m.attachments as Array<{ name?: string; url?: string; uploadId?: string; websiteUploadId?: string; mimeType?: string }> | null) ?? [];
          return (
            <li key={m.id} className={cn("flex", m.direction === "OUT" ? "justify-end" : "justify-start")}>
              <div
                className={cn(
                  "max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap",
                  m.isInternalNote ? "border border-warning/40 bg-warning/10" : m.direction === "OUT" ? "bg-primary/12 dark:bg-primary/20" : "border bg-card",
                )}
              >
                {m.isInternalNote ? <p className="mb-1 text-[11px] font-semibold text-warning">Internal note</p> : null}
                {m.templateName ? <p className="mb-1 text-[11px] text-muted-foreground">Template: {m.templateName}</p> : null}
                {m.body}
                {files.length ? (
                  <ul className="mt-2 space-y-1">
                    {files.map((f, i) => {
                      const href = f.uploadId ? `/api/files/${f.uploadId}` : f.websiteUploadId ? `/api/website/uploads/${f.websiteUploadId}` : f.url?.startsWith("http") ? f.url : null;
                      const isImage = f.mimeType?.startsWith("image/") && href;
                      return (
                        <li key={i}>
                          {isImage ? (
                            // eslint-disable-next-line @next/next/no-img-element -- private, permission-checked file
                            <img src={href!} alt={f.name ?? "Attachment"} className="max-h-48 rounded-lg border" loading="lazy" />
                          ) : href ? (
                            <a href={href} className="inline-flex items-center gap-1 text-xs underline underline-offset-2" target="_blank" rel="noreferrer">
                              <Paperclip className="size-3" aria-hidden /> {f.name ?? "Attachment"}
                            </a>
                          ) : (
                            <span className="text-xs text-muted-foreground">📎 {f.name ?? "Attachment"}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {m.direction === "OUT" ? `${m.sentBy?.name ?? "Pinta"} · ` : ""}
                  {formatManila(m.sentAt, "MMM d, h:mm a")}
                  {m.readAt ? " · read" : m.deliveredAt ? " · delivered" : ""}
                  {m.error ? <span className="text-danger"> · {m.error}</span> : null}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      {reply ? (
        <Composer
          conversationId={c.id}
          channel={c.channel}
          canReply={t.canReply}
          windowOpen={t.window.open}
          windowLabel={c.channel === "WHATSAPP" || c.channel === "MESSENGER" ? windowLabel(t.window.msLeft) : null}
          vars={{ name: c.customer?.name ?? null, firstName: first, reference: c.lead?.reference ?? null, company: company.brandName }}
          canned={canned.map((x) => ({ id: x.id, title: x.title, body: x.body, channel: x.channel }))}
          templates={templates.map((x) => ({ name: x.name, language: x.language }))}
          tdsLinks={products.map((p) => ({ label: `${p.code} ${p.name} TDS`, url: `${site}/docs/tds/${p.code}.pdf` }))}
          assistant={assistantOn}
        />
      ) : null}
    </div>
  );
}

async function CustomerPanel({ t }: { t: NonNullable<Awaited<ReturnType<typeof getThread>>> }) {
  const cu = t.c.customer!;
  const lead = t.c.lead;
  const dupes = await db.customer.findMany({
    where: {
      id: { not: cu.id },
      deletedAt: null,
      mergedIntoId: null,
      OR: [{ name: { equals: cu.name, mode: "insensitive" } }, ...(cu.phones.length ? [{ phones: { hasSome: cu.phones } }] : []), ...(cu.emails.length ? [{ emails: { hasSome: cu.emails } }] : [])],
    },
    take: 3,
    select: { id: true, name: true },
  });
  const today = toManilaYmd();
  return (
    <>
      <div className="space-y-2 rounded-xl border bg-card p-3 text-sm">
        <h3 className="font-semibold">{cu.name}</h3>
        {cu.company ? <p className="text-muted-foreground">{cu.company}</p> : null}
        <ul className="space-y-0.5 text-xs">
          {cu.phones.map((p) => (
            <li key={p}>
              <a className="underline-offset-2 hover:underline" href={`tel:${p}`}>
                {p}
              </a>
            </li>
          ))}
          {cu.emails.map((e) => (
            <li key={e}>
              <a className="underline-offset-2 hover:underline" href={`mailto:${e}`}>
                {e}
              </a>
            </li>
          ))}
          {cu.address ? <li className="text-muted-foreground">{cu.address}</li> : null}
          <li className="text-muted-foreground">
            On: {[...new Set(cu.conversations.map((c) => CHANNEL_LABEL[c.channel] ?? c.channel))].join(", ")}
          </li>
        </ul>
        <TagEditor customerId={cu.id} tags={cu.tags} />
        {dupes.map((d) => (
          <MergeButton key={d.id} fromId={d.id} intoId={cu.id} label={d.name} />
        ))}
      </div>
      {lead ? (
        <div className="space-y-2 rounded-xl border bg-card p-3 text-sm">
          <h3 className="font-semibold">Lead {lead.reference}</h3>
          <p className="text-xs text-muted-foreground">
            {lead.type.replace(/_/g, " ").toLowerCase()} · from {lead.source.toLowerCase()}
            {lead.projectAddress ? ` · ${lead.projectAddress}` : ""}
          </p>
          <LeadStatusSelect leadId={lead.id} status={lead.status} />
          <BookInspection leadId={lead.id} today={today} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" render={<Link href={`/engineering/quotations/new?lead=${lead.id}`} />}>
              Create quotation
            </Button>
            <Button size="sm" variant="outline" render={<Link href={`/engineering/jobs/new?lead=${lead.id}`} />}>
              Create job order
            </Button>
          </div>
        </div>
      ) : null}
      <div className="space-y-2 rounded-xl border bg-card p-3 text-sm">
        <h3 className="font-semibold">History</h3>
        <ul className="space-y-1 text-xs">
          {cu.websiteOrders.map((o) => (
            <li key={o.orderNumber}>
              <Link className="underline-offset-2 hover:underline" href={`/engineering/orders/${o.orderNumber}`}>
                {o.orderNumber}
              </Link>{" "}
              · {o.status.replace(/_/g, " ").toLowerCase()} · {formatPHP(o.totalCentavos)}
            </li>
          ))}
          {cu.leads.map((l) => (
            <li key={l.id}>
              {l.reference} · {l.status.toLowerCase()}
            </li>
          ))}
          {cu.inspections.map((i) => (
            <li key={i.id}>
              Inspection {i.number} · {i.status.toLowerCase()}
              {i.scheduledAt ? ` · ${formatManila(i.scheduledAt, "MMM d")}` : ""}
            </li>
          ))}
          {cu.quotations.map((q) => (
            <li key={q.id}>
              Quotation {q.number} · {q.status.toLowerCase()}
            </li>
          ))}
          {cu.jobOrders.map((j) => (
            <li key={j.id}>
              Job {j.number} · {j.status.toLowerCase()}
            </li>
          ))}
          {!cu.websiteOrders.length && !cu.leads.length && !cu.inspections.length ? <li className="text-muted-foreground">Nothing else yet.</li> : null}
        </ul>
      </div>
    </>
  );
}
