/* eslint-disable @next/next/no-img-element -- static SVG brand files; next/image adds nothing here */
import { cn } from "@/lib/utils";

/**
 * Pinta brand marks (files in public/brand/, from the Pinta logo kit).
 * Drip mark + lowercase wordmark with an orange underline. Keep clear space equal to
 * the height of the drip's top band; minimum 120 px wide with tagline, 80 px without.
 */

const MARK_TONES = { orange: "#fd6600", ink: "#0b2131", white: "#ffffff" } as const;

/** The drip on its own (inline SVG so it inherits size and can recolour). */
export function PintaMark({
  className,
  tone = "orange",
}: {
  className?: string;
  tone?: keyof typeof MARK_TONES;
}) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden className={cn("size-8", className)}>
      <g fill={MARK_TONES[tone]}>
        <rect x="12" y="18" width="96" height="26" rx="13" />
        <rect x="28" y="30" width="14" height="44" rx="7" />
        <rect x="56" y="30" width="14" height="66" rx="7" />
        <rect x="84" y="30" width="14" height="32" rx="7" />
        <circle cx="63" cy="108" r="5" />
      </g>
    </svg>
  );
}

/** App icon: the drip on a rounded ink tile (favicon / PWA style). */
export function PintaAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" aria-hidden className={cn("size-9", className)}>
      <rect width="512" height="512" rx="115.2" fill="#0b2131" />
      <g fill="#fd6600">
        <rect x="108.54" y="133.12" width="294.91" height="79.87" rx="39.94" />
        <rect x="157.7" y="169.98" width="43.01" height="135.17" rx="21.5" />
        <rect x="243.71" y="169.98" width="43.01" height="202.75" rx="21.5" />
        <rect x="329.73" y="169.98" width="43.01" height="98.3" rx="21.5" />
        <circle cx="265.22" cy="409.6" r="15.36" />
      </g>
    </svg>
  );
}

/**
 * Full logo. `variant="auto"` shows the primary logo in light mode and the on-dark logo
 * in dark mode; `onDark` forces the light-on-ink version (sidebar, ink panels).
 */
export function PintaLogo({
  className,
  withTagline = true,
  variant = "auto",
}: {
  className?: string;
  withTagline?: boolean;
  variant?: "auto" | "light" | "onDark" | "monoWhite";
}) {
  const alt = withTagline ? "Pinta by COVERALL" : "Pinta";
  const light = withTagline ? "/brand/pinta-logo-primary.svg" : "/brand/pinta-logo-no-tagline.svg";
  const dark = "/brand/pinta-logo-on-dark.svg";
  const img = (src: string, extra?: string) => (
    <img
      src={src}
      alt={alt}
      width={403}
      height={152}
      className={cn("h-10 w-auto select-none", extra, className)}
      draggable={false}
    />
  );
  if (variant === "light") return img(light);
  if (variant === "onDark") return img(dark);
  if (variant === "monoWhite") return img("/brand/pinta-logo-mono-white.svg");
  return (
    <>
      {img(light, "dark:hidden")}
      {img(dark, "hidden dark:block")}
    </>
  );
}
