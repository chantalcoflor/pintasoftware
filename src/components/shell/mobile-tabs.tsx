"use client";

import { CalendarClock, HardHat, House, Plane, ReceiptText } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const TABS = [
  { href: "/me", key: "home", icon: House },
  { href: "/me/attendance", key: "attendance", icon: CalendarClock },
  { href: "/me/jobs", key: "jobs", icon: HardHat },
  { href: "/me/leave", key: "leave", icon: Plane },
  { href: "/me/payslips", key: "payslips", icon: ReceiptText },
] as const;

/** Bottom tab bar for employees on phones. */
export function MobileTabs() {
  const pathname = usePathname();
  const t = useTranslations("tabs");
  return (
    <nav
      aria-label={t("label")}
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="grid grid-cols-5">
        {TABS.map((tab) => {
          const active = tab.href === "/me" ? pathname === "/me" : pathname.startsWith(tab.href);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
                  active ? "text-orange-700 dark:text-orange-400" : "text-muted-foreground",
                )}
              >
                <tab.icon className="size-5" aria-hidden />
                {t(tab.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
