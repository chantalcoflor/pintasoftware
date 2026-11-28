import { PintaMark } from "@/components/brand/pinta-logo";
import { company } from "@/config/company";

/** Left brand panel of the auth screens: ink background with an orange paint stroke. */
export function BrandPanel() {
  return (
    <aside className="relative flex overflow-hidden bg-ink-900 text-white md:min-h-dvh md:w-[55%]">
      <svg
        aria-hidden
        viewBox="0 0 800 900"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id="stroke" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#fd6600" stopOpacity="0" />
            <stop offset=".25" stopColor="#fd6600" stopOpacity=".9" />
            <stop offset="1" stopColor="#ff9933" stopOpacity=".75" />
          </linearGradient>
          <filter id="rough" x="-20%" y="-60%" width="140%" height="220%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035 0.9" numOctaves="2" seed="7" />
            <feDisplacementMap in="SourceGraphic" scale="14" />
          </filter>
        </defs>
        <path
          d="M-40 760 C 140 680, 300 830, 470 745 S 760 630, 860 690"
          fill="none"
          stroke="url(#stroke)"
          strokeWidth="92"
          strokeLinecap="round"
          filter="url(#rough)"
          opacity=".85"
        />
        <path
          d="M-20 850 C 180 800, 330 900, 520 840 S 780 780, 860 810"
          fill="none"
          stroke="#fd6600"
          strokeWidth="10"
          strokeLinecap="round"
          opacity=".35"
          filter="url(#rough)"
        />
        <circle cx="690" cy="160" r="220" fill="#12324a" opacity=".55" />
      </svg>
      <div className="relative z-10 flex w-full flex-col justify-between gap-6 px-6 py-6 md:px-14 md:py-12">
        <div className="flex items-center gap-3">
          <PintaMark className="size-10" />
          <span className="text-2xl font-extrabold tracking-tight">Pinta</span>
        </div>
        <div className="hidden max-w-md space-y-4 md:block">
          <p className="text-sm font-semibold tracking-[0.2em] text-orange-400 uppercase">
            {company.productTagline}
          </p>
          <h1 className="text-4xl leading-tight font-bold">
            People, pay and projects in one place.
          </h1>
          <p className="text-base text-ink-200">
            HR, payroll, the customer inbox, job orders and stock for the whole CPPMI team.
          </p>
        </div>
        <p className="text-xs text-ink-300 md:text-sm">
          {company.legalName} · {company.address.city}, {company.address.province}
        </p>
      </div>
    </aside>
  );
}
