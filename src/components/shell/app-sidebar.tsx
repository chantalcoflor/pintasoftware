"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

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
  useSidebar,
} from "@/components/ui/sidebar";
import type { NavGroup } from "@/config/nav";

import { NAV_ICONS } from "./icons";

function isActive(pathname: string, href: string, homePath: string) {
  if (href === "/home") return pathname === homePath;
  if (["/admin", "/engineering", "/it", "/me"].includes(href)) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppSidebar({ groups, homePath }: { groups: NavGroup[]; homePath: string }) {
  const pathname = usePathname();
  const { state, setOpenMobile } = useSidebar();
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-16 justify-center px-3">
        <Link href={homePath} aria-label="Pinta home" className="flex items-center text-white">
          {state === "collapsed" ? (
            <PintaAppIcon className="size-8" />
          ) : (
            <PintaLogo variant="onDark" className="h-10" />
          )}
        </Link>
      </SidebarHeader>
      <SidebarContent>
        {groups.map((g) => (
          <SidebarGroup key={g.label}>
            <SidebarGroupLabel>{g.label}</SidebarGroupLabel>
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
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="px-4 pb-4 text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
        Pinta by COVERALL
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
