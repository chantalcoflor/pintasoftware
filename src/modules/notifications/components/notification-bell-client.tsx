"use client";

import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { markAllNotificationsRead, openNotification, refreshBell } from "../actions";
import type { BellData } from "../queries";

import { relativeTime } from "./relative-time";

const POLL_MS = 60_000;

export function NotificationBellClient({ initial }: { initial: BellData }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  // Re-sync when the server sends fresh data (e.g. after router.refresh()).
  const [lastInitial, setLastInitial] = useState(initial);
  if (lastInitial !== initial) {
    setLastInitial(initial);
    setData(initial);
  }
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible")
        void refreshBell()
          .then(setData)
          .catch(() => undefined);
    };
    const t = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const count = data.unread;
  const label = count > 99 ? "99+" : String(count);

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o)
          void refreshBell()
            .then(setData)
            .catch(() => undefined);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={count ? `Notifications, ${label} unread` : "Notifications"}
          />
        }
      >
        <Bell />
        {count ? (
          <span className="absolute -top-0.5 -right-0.5 min-w-4.5 rounded-full bg-primary px-1 text-[0.65rem] leading-4.5 font-bold text-primary-foreground">
            {label}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-semibold">Notifications</span>
          <Button
            variant="ghost"
            size="sm"
            disabled={!count || pending}
            onClick={() =>
              start(async () => {
                await markAllNotificationsRead();
                setData(await refreshBell());
              })
            }
          >
            <CheckCheck data-icon="inline-start" /> Mark all as read
          </Button>
        </div>
        <ul className="max-h-[60vh] overflow-y-auto">
          {data.latest.length ? (
            data.latest.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  className={cn(
                    "flex w-full gap-3 px-3 py-2.5 text-left outline-none hover:bg-muted focus-visible:bg-muted",
                    !n.readAt && "bg-primary/5",
                  )}
                  onClick={() =>
                    start(async () => {
                      const href = await openNotification(n.id);
                      setOpen(false);
                      setData(await refreshBell());
                      if (href) router.push(href);
                    })
                  }
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      n.readAt ? "bg-transparent" : "bg-primary",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm", !n.readAt && "font-semibold")}>
                      {n.title}
                    </span>
                    {n.body ? (
                      <span className="line-clamp-2 block text-xs text-muted-foreground">
                        {n.body}
                      </span>
                    ) : null}
                    <span className="mt-0.5 block text-[0.7rem] text-muted-foreground">
                      {relativeTime(n.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-8 text-center text-sm text-muted-foreground">
              You&apos;re all caught up.
            </li>
          )}
        </ul>
        <div className="border-t px-3 py-2 text-center">
          <Link
            href="/notifications"
            onClick={() => setOpen(false)}
            className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
          >
            See all notifications
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
