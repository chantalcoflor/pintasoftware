import type { Metadata } from "next";
import Image from "next/image";

import { company } from "@/config/company";
import { formatManila } from "@/lib/dates";
import { PortalSignOff } from "@/modules/ops/components/portal-client";
import { jobForToken } from "@/modules/ops/portal";
import { sqmOf } from "@/modules/reports/aggregate";

export const metadata: Metadata = { title: "Your project", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { PLANNED: "Scheduled", ONGOING: "In progress", ON_HOLD: "On hold", DONE: "Finished", CANCELLED: "Cancelled" };

/** Customer view of one job (no login): schedule, progress, photos and sign-off. */
export default async function PortalJobPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const j = await jobForToken(token);
  if (!j) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">This link isn&apos;t valid</h1>
        <p className="mt-2 text-muted-foreground">
          Please ask {company.brandName} for a new link: {company.contact.mobiles[0]} · {company.contact.email}
        </p>
      </main>
    );
  }
  const photos = j.dailyReports.flatMap((r) => (Array.isArray(r.photos) ? (r.photos as Array<{ uploadId: string; kind?: string; caption?: string }>).map((p) => ({ ...p, date: r.date })) : []));
  const totalSqm = j.dailyReports.reduce((a, r) => a + sqmOf(r.sqmDone), 0);
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Image src="/brand/pinta-logo-primary.svg" alt={company.productTagline} width={140} height={52} priority />
        <p className="text-right text-xs text-muted-foreground">
          {company.legalName}
          <br />
          {company.contact.mobiles[0]} · {company.contact.email}
        </p>
      </header>
      <section className="space-y-2 rounded-2xl border bg-card p-5">
        <p className="text-sm text-muted-foreground">
          {j.number} · for {j.customer.name}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{j.title}</h1>
        <p className="text-sm">{j.siteAddress}</p>
        <dl className="grid grid-cols-2 gap-3 pt-2 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">Status</dt>
            <dd className="font-semibold">{STATUS[j.status] ?? j.status}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Schedule</dt>
            <dd>{j.startDate ? `${formatManila(j.startDate)}${j.endDate ? ` – ${formatManila(j.endDate)}` : ""}` : "To be scheduled"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Progress</dt>
            <dd className="font-semibold tabular-nums">{j.progressPct}%</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Area coated so far</dt>
            <dd className="tabular-nums">{Math.round(totalSqm)} m²</dd>
          </div>
        </dl>
        <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={j.progressPct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
          <div className="h-full bg-[#0b5d5c]" style={{ width: `${j.progressPct}%` }} />
        </div>
        {j.warranty ? <p className="text-sm">Warranty: {j.warranty.years} year(s), until {formatManila(j.warranty.endDate)}.</p> : null}
      </section>
      {j.dailyReports.length ? (
        <section className="space-y-2" aria-labelledby="updates">
          <h2 id="updates" className="text-lg font-semibold">
            Daily updates
          </h2>
          <ul className="divide-y rounded-2xl border bg-card">
            {j.dailyReports.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-2 px-4 py-2 text-sm">
                <span>{formatManila(r.date, "EEE, MMM d")}</span>
                <span className="text-muted-foreground">
                  {r.progressPct}% · {Math.round(sqmOf(r.sqmDone))} m²{r.weather ? ` · ${r.weather.toLowerCase()}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {photos.length ? (
        <section className="space-y-2" aria-labelledby="photos">
          <h2 id="photos" className="text-lg font-semibold">
            Photos
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {photos.map((p) => (
              <figure key={p.uploadId} className="overflow-hidden rounded-xl border bg-card">
                {/* eslint-disable-next-line @next/next/no-img-element -- private, token-scoped image route */}
                <img src={`/api/portal/${token}/photo/${p.uploadId}`} alt={`${(p.kind ?? "progress").toLowerCase()} photo, ${formatManila(p.date)}`} className="aspect-square w-full object-cover" loading="lazy" />
                <figcaption className="px-2 py-1 text-xs text-muted-foreground">
                  {(p.kind ?? "progress").toLowerCase()} · {formatManila(p.date, "MMM d")}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      ) : null}
      <section className="rounded-2xl border bg-card p-5" aria-labelledby="signoff">
        <h2 id="signoff" className="text-lg font-semibold">
          Sign-off
        </h2>
        {j.clientSignedOffAt ? (
          <p className="text-sm">
            Signed off by {j.clientSignedOffName} on {formatManila(j.clientSignedOffAt, "MMM d, yyyy h:mm a")}. Thank you!
          </p>
        ) : j.status === "DONE" ? (
          <PortalSignOff token={token} />
        ) : (
          <p className="text-sm text-muted-foreground">You can sign off here once the crew finishes the job.</p>
        )}
      </section>
    </main>
  );
}
