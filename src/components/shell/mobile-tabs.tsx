"use client";

import { CalendarClock, HardHat, House, Plane, ReceiptText } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const TABS = [
  { href: "/me", label: "Home", icon: House },
  { href: "/me/attendance", label: "Attendance", icon: CalendarClock },
  { href: "/me/jobs", label: "Jobs", icon: HardHat },
  { href: "/me/leave", label: "Leave", icon: Plane },
  { href: "/me/payslips", label: "Payslips", icon: ReceiptText },
];

/** Bottom tab bar for employees on phones. */
export function MobileTabs() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Employee"
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="grid grid-cols-5">
        {TABS.map((t) => {
          const active = t.href === "/me" ? pathname === "/me" : pathname.startsWith(t.href);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
                  active ? "text-orange-700 dark:text-orange-400" : "text-muted-foreground",
                )}
              >
                <t.icon className="size-5" />
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
