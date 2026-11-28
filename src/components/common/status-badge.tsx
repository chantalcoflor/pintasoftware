import { cn } from "@/lib/utils";

/** Status colors from the design system: Approved green, Pending amber, Rejected red, Draft gray. */
const TONES = {
  success: "bg-success/12 text-success ring-success/25",
  warning: "bg-warning/12 text-warning ring-warning/25",
  danger: "bg-danger/12 text-danger ring-danger/25",
  info: "bg-info/12 text-info ring-info/25",
  neutral: "bg-muted text-muted-foreground ring-border",
  brand: "bg-primary/15 text-orange-700 ring-primary/30 dark:text-orange-300",
} as const;

export type StatusTone = keyof typeof TONES;

const STATUS_TONE: Record<string, StatusTone> = {
  APPROVED: "success",
  PAID: "success",
  REGULAR: "success",
  DONE: "success",
  WON: "success",
  ACCEPTED: "success",
  ACTIVE: "success",
  COMPLETED: "success",
  PRESENT: "success",
  PENDING: "warning",
  PROBATIONARY: "warning",
  SUBMITTED: "warning",
  OPEN: "warning",
  COMPUTED: "info",
  ONGOING: "info",
  SENT: "info",
  CONTACTED: "info",
  QUALIFIED: "info",
  QUOTED: "info",
  PLANNED: "info",
  NEW: "brand",
  LATE: "warning",
  ON_HOLD: "warning",
  REJECTED: "danger",
  DENIED: "danger",
  LOST: "danger",
  CANCELLED: "danger",
  FAILED: "danger",
  TERMINATED: "danger",
  ABSENT: "danger",
  EXPIRED: "danger",
  LOCKED: "neutral",
  DRAFT: "neutral",
  CLOSED: "neutral",
  RESIGNED: "neutral",
  RETIRED: "neutral",
};

export function toneFor(status: string): StatusTone {
  return STATUS_TONE[status.toUpperCase()] ?? "neutral";
}

/** "ON_HOLD" → "On hold" */
export function humanize(value: string): string {
  const s = value.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function StatusBadge({
  status,
  tone,
  label,
  className,
}: {
  status: string;
  tone?: StatusTone;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        TONES[tone ?? toneFor(status)],
        className,
      )}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label ?? humanize(status)}
    </span>
  );
}
