"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";

import { PintaAppIcon, PintaLogo } from "@/components/brand/pinta-logo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

import { NAV_ICONS } from "./icons";
import type { VisibleNavGroup } from "./nav-filter";

const STORE_KEY = "pinta.sidebar.groups";

function isActive(pathname: string, href: string, homePath: string) {
  if (href === "/home") return pathname === homePath;
  return pathname === href || pathname.startsWith(`${href}/`);
}

const EMPTY: Record<string, boolean> = {};
let cachedRaw: string | null = null;
let cachedValue: Record<string, boolean> = EMPTY;

/** Stable snapshot of the saved open/closed groups (same object until storage changes). */
function readOpen(): Record<string, boolean> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedValue = raw ? (JSON.parse(raw) as Record<string, boolean>) : EMPTY;
    } catch {
      cachedValue = EMPTY;
    }
  }
  return cachedValue;
}
const noop = () => () => {};
const serverSnapshot = () => EMPTY;

export function AppSidebar({ groups, homePath }: { groups: VisibleNavGroup[]; homePath: string }) {
  const pathname = usePathname();
  const { state, setOpenMobile } = useSidebar();
  const stored = useSyncExternalStore(noop, readOpen, serverSnapshot);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  const isOpen = (g: VisibleNavGroup) => {
    if (g.label === "") return true;
    if (g.label in overrides) return overrides[g.label]!;
    if (g.label in stored) return stored[g.label]!;
    // Open secondary groups automatically when you're on one of their pages.
    return g.primary || g.items.some((i) => isActive(pathname, i.href, homePath));
  };
  const toggle = (g: VisibleNavGroup) => {
    const next = { ...stored, ...overrides, [g.label]: !isOpen(g) };
    setOverrides(next);
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };
  const firstSecondary = groups.findIndex((g) => !g.primary);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-16 justify-center px-3">
        <Link href={homePath} aria-label="Pinta home" className="flex items-center">
          {state === "collapsed" ? (
            <PintaAppIcon className="size-8" />
          ) : (
            <PintaLogo variant="onDark" className="-ml-2 h-11" />
          )}
        </Link>
      </SidebarHeader>
      <SidebarContent className="gap-0">
        {groups.map((g, gi) => {
          const open = isOpen(g) || state === "collapsed";
          return (
            <div key={g.label || "top"}>
              {gi === firstSecondary ? (
                <>
                  <SidebarSeparator className="my-2" />
                  <p className="px-4 pt-1 pb-0.5 text-[10px] font-semibold tracking-[0.14em] text-sidebar-foreground/45 uppercase group-data-[collapsible=icon]:hidden">
                    Other areas
                  </p>
                </>
              ) : null}
              <SidebarGroup className="py-1">
                {g.label ? (
                  <SidebarGroupLabel
                    render={
                      <button
                        type="button"
                        onClick={() => toggle(g)}
                        aria-expanded={open}
                        className="w-full cursor-pointer justify-between hover:text-sidebar-foreground"
                      />
                    }
                  >
                    {g.label}
                    <ChevronRight
                      className={cn("size-3.5 transition-transform", open && "rotate-90")}
                    />
                  </SidebarGroupLabel>
                ) : null}
                {open ? (
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {g.items.map((item) => {
                        const Icon = NAV_ICONS[item.icon] ?? NAV_ICONS.House!;
                        const href = item.href === "/home" ? homePath : item.href;
                        return (
                          <SidebarMenuItem key={`${g.label}-${item.href}`}>
                            <SidebarMenuButton
                              isActive={isActive(pathname, item.href, homePath)}
                              tooltip={item.title}
                              render={<Link href={href} onClick={() => setOpenMobile(false)} />}
                            >
                              <Icon />
                              <span>{item.title}</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        );
                      })}
                    </SidebarMenu>
                  </SidebarGroupContent>
                ) : null}
              </SidebarGroup>
            </div>
          );
        })}
      </SidebarContent>
      <SidebarFooter className="px-4 pb-4 text-xs text-sidebar-foreground/50 group-data-[collapsible=icon]:hidden">
        Pinta by COVERALL
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
