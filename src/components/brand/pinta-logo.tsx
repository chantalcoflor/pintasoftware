import { cn } from "@/lib/utils";

/** Pinta wordmark: a paint-stroke "P" mark + the name. */
export function PintaMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <rect width="32" height="32" rx="8" fill="#fd6600" />
      <path
        d="M10 25V8.5h7.2c3.6 0 6 2.2 6 5.4s-2.4 5.4-6 5.4H14"
        fill="none"
        stroke="#061521"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9 27.5c4-1.2 9-1.4 14-.4"
        stroke="#061521"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity=".55"
      />
    </svg>
  );
}

export function PintaLogo({
  className,
  withTagline = false,
}: {
  className?: string;
  withTagline?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <PintaMark />
      <span className="flex flex-col leading-none">
        <span className="text-lg font-extrabold tracking-tight">Pinta</span>
        {withTagline ? (
          <span className="mt-0.5 text-[0.65rem] font-semibold tracking-[0.16em] uppercase opacity-70">
            by COVERALL
          </span>
        ) : null}
      </span>
    </span>
  );
}
