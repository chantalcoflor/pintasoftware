import Link from "next/link";

import { cn } from "@/lib/utils";

const TABS = [
  ["/admin/payroll", "Runs"],
  ["/admin/payroll/loans", "Loans"],
  ["/admin/payroll/thirteenth", "13th month"],
  ["/admin/payroll/reports", "Reports"],
  ["/admin/payroll/settings", "Settings"],
] as const;

export function PayrollNav({ current }: { current: string }) {
  return (
    <nav aria-label="Payroll sections" className="flex gap-1 overflow-x-auto border-b">
      {TABS.map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? "page" : undefined}
          className={cn(
            "-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm whitespace-nowrap",
            href === current ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function PayrollHeader({ title, description, current }: { title: string; description: string; current: string }) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <PayrollNav current={current} />
    </div>
  );
}
