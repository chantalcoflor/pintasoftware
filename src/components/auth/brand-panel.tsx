import {
  Boxes,
  CalendarCheck2,
  CheckCircle2,
  Inbox,
  MessageCircle,
  Users,
  Wallet,
} from "lucide-react";

import { PintaMark } from "@/components/brand/pinta-logo";
import { company } from "@/config/company";

/** Decorative glass card used in the showcase. */
function GlassCard({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={`rounded-2xl border border-white/10 bg-white/[0.06] p-4 shadow-[0_24px_48px_-20px_rgb(0_0_0/0.6)] backdrop-blur-md ${className ?? ""}`}
    >
      {children}
    </div>
  );
}

/**
 * Right-hand showcase of the auth screens: ink panel with a soft glow, faint grid,
 * a large drip watermark and a stack of product preview cards (sample text only).
 */
export function BrandPanel() {
  return (
    <aside className="relative hidden overflow-hidden rounded-[28px] bg-ink-900 text-white lg:flex">
      {/* Glows */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -left-32 size-[520px] rounded-full bg-teal-500/20 blur-[120px]" />
        <div className="absolute -right-24 -bottom-48 size-[560px] rounded-full bg-orange-500/25 blur-[130px]" />
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)",
            backgroundSize: "44px 44px",
            maskImage: "radial-gradient(ellipse 80% 70% at 60% 40%, #000 30%, transparent 100%)",
          }}
        />
        <PintaMark
          tone="white"
          className="absolute -top-10 -right-16 size-[420px] opacity-[0.04]"
        />
      </div>

      <div className="relative z-10 flex w-full flex-col justify-between gap-10 p-12 xl:p-14">
        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/80">
          <span className="size-1.5 rounded-full bg-orange-500" />
          {company.productTagline} · internal workspace
        </div>

        <div className="max-w-lg space-y-5">
          <h2 className="text-[2.6rem] leading-[1.08] font-semibold tracking-tight text-balance">
            Every team at CPPMI, working from <span className="text-orange-400">one place</span>.
          </h2>
          <p className="max-w-md text-[15px] leading-relaxed text-ink-200">
            People and payroll, customer inquiries, site inspections, job orders and stock,
            connected so nothing slips between spreadsheets.
          </p>
        </div>

        {/* Product preview (decorative) */}
        <div aria-hidden className="relative mx-auto h-[290px] w-full max-w-[480px] select-none">
          <GlassCard className="absolute top-0 left-0 w-[78%]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-lg bg-orange-500/15 text-orange-400">
                  <Wallet className="size-4" />
                </span>
                <div>
                  <p className="text-sm font-medium">Payroll · cut-off B</p>
                  <p className="text-xs text-white/55">Pay date Jun 30 · 38 payslips</p>
                </div>
              </div>
              <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                Ready to approve
              </span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
              {[
                ["Gross", "₱512,840"],
                ["Deductions", "₱41,215"],
                ["Net pay", "₱471,625"],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-white/5 px-2.5 py-2">
                  <p className="text-white/50">{k}</p>
                  <p className="mt-0.5 font-semibold tabular-nums">{v}</p>
                </div>
              ))}
            </div>
          </GlassCard>

          <GlassCard className="absolute top-[120px] right-0 w-[70%]">
            <div className="flex items-start gap-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-teal-400/15 text-teal-300">
                <MessageCircle className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium">New site inspection request</p>
                  <span className="shrink-0 text-[11px] text-white/45">2 min</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-white/55">
                  Roof deck waterproofing · 120 sqm · Cavite
                </p>
                <div className="mt-2.5 flex gap-1.5">
                  <span className="rounded-md bg-white/8 px-1.5 py-0.5 text-[10px] text-white/70">
                    Website
                  </span>
                  <span className="rounded-md bg-white/8 px-1.5 py-0.5 text-[10px] text-white/70">
                    Unassigned
                  </span>
                </div>
              </div>
            </div>
          </GlassCard>

          <GlassCard className="absolute bottom-0 left-[8%] w-[62%] py-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="size-5 shrink-0 text-emerald-300" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">Leave approved · 2 days</p>
                <p className="truncate text-xs text-white/55">Added to the company calendar</p>
              </div>
            </div>
          </GlassCard>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-white/70">
            {[
              [Users, "People & payroll"],
              [Inbox, "Customer inbox"],
              [CalendarCheck2, "Inspections & jobs"],
              [Boxes, "Production & stock"],
            ].map(([Icon, label]) => {
              const I = Icon as typeof Users;
              return (
                <li key={label as string} className="flex items-center gap-1.5">
                  <I className="size-3.5 text-orange-400" />
                  {label as string}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </aside>
  );
}
