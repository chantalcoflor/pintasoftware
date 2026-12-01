import { cookies } from "next/headers";
import { Suspense } from "react";

import { FlashToasts } from "@/components/common/denied-toast";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { AppSidebar } from "@/components/shell/app-sidebar";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { CommandSearch } from "@/components/shell/command-search";
import { PwaClient } from "@/components/pwa/pwa-client";
import { MobileTabs } from "@/components/shell/mobile-tabs";
import { navFor } from "@/components/shell/nav-filter";
import { QuickAdd } from "@/components/shell/quick-add";
import { quickAddFor } from "@/components/shell/quick-add-items";
import { UserMenu } from "@/components/shell/user-menu";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { AssistantPanel } from "@/modules/assistant/components/assistant-panel";
import { ChatBadge } from "@/modules/chat/components/chat-badge";
import { totalUnread } from "@/modules/chat/service";
import { intentsFor } from "@/modules/assistant/intents";
import { cn } from "@/lib/utils";
import { NotificationBell } from "@/modules/notifications/components/notification-bell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  const groups = navFor(user.permissions, user.roleKey);
  const sidebarOpen = (await cookies()).get("sidebar_state")?.value !== "false";
  const isApplicator = user.roleKey === "APPLICATOR";
  const chatUnread = user.permissions.has("chat.use") ? await totalUnread(user.id).catch(() => 0) : null;
  const assistant = user.permissions.has("assistant.use") && (await db.setting.findUnique({ where: { key: "assistant.enabled" } }))?.value === true;

  return (
    <SidebarProvider defaultOpen={sidebarOpen}>
      <AppSidebar groups={groups} homePath={user.homePath} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur sm:px-4">
          <SidebarTrigger className="size-9" />
          <Separator orientation="vertical" className="mx-1 h-6" />
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <CommandSearch groups={groups} homePath={user.homePath} />
          </div>
          <div className="flex items-center gap-1 sm:gap-2">
            <QuickAdd items={quickAddFor(user.permissions)} />
            {assistant ? <AssistantPanel examples={intentsFor(user).slice(0, 5).map((i) => i.example)} /> : null}
            {chatUnread !== null ? <ChatBadge initial={chatUnread} /> : null}
            <NotificationBell userId={user.id} />
            <ThemeToggle />
            <UserMenu name={user.name ?? user.username} role={user.roleLabel} email={user.email} />
          </div>
        </header>
        <div
          className={cn(
            "mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6",
            isApplicator && "pb-24 md:pb-6",
          )}
        >
          <div className="mb-4">
            <Breadcrumbs />
          </div>
          {children}
        </div>
      </SidebarInset>
      {isApplicator ? <MobileTabs /> : null}
      <PwaClient dev={process.env.NODE_ENV !== "production"} />
      <Suspense>
        <FlashToasts />
      </Suspense>
    </SidebarProvider>
  );
}
