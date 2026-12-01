import type { Metadata } from "next";
import Image from "next/image";

import { company } from "@/config/company";
import { db } from "@/lib/db";
import { ApplyForm } from "@/modules/hr/components/recruitment-client";

export const metadata: Metadata = { title: "Careers", robots: { index: true, follow: true } };
export const dynamic = "force-dynamic";

/** Public list of open positions with an application form (no sign-in). */
export default async function CareersPage() {
  const openings = await db.jobOpening.findMany({ where: { isOpen: true }, orderBy: { createdAt: "desc" }, include: { department: { select: { name: true } } } });
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <header className="space-y-2">
        <Image src="/brand/pinta-logo-primary.svg" alt={company.productTagline} width={160} height={60} priority />
        <h1 className="text-3xl font-semibold tracking-tight">Work with {company.brandName}</h1>
        <p className="text-muted-foreground">{company.legalName} · {company.address.full}</p>
      </header>
      {openings.length ? (
        openings.map((o) => (
          <section key={o.id} className="space-y-4 rounded-2xl border bg-card p-5" aria-labelledby={`o-${o.id}`}>
            <div>
              <h2 id={`o-${o.id}`} className="text-xl font-semibold">
                {o.title}
              </h2>
              {o.department ? <p className="text-sm text-muted-foreground">{o.department.name}</p> : null}
            </div>
            {o.description ? <p className="text-sm whitespace-pre-line">{o.description}</p> : null}
            <ApplyForm openingId={o.id} title={o.title} />
          </section>
        ))
      ) : (
        <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">No open positions right now. Please check again soon.</p>
      )}
    </main>
  );
}
