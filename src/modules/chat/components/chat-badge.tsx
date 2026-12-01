"use client";

import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { unreadAction } from "../actions";

/** Header link to Messages with the unread count (checked every 30 seconds while visible). */
export function ChatBadge({ initial }: { initial: number }) {
  const [n, setN] = useState(initial);
  const path = usePathname();
  useEffect(() => {
    let alive = true;
    const tick = () => {
      if (document.visibilityState === "visible") void unreadAction().then((x) => alive && setN(x)).catch(() => undefined);
    };
    tick();
    const t = setInterval(tick, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [path]);
  return (
    <Link href="/chat" className="relative flex size-9 items-center justify-center rounded-lg hover:bg-muted" aria-label={n ? `Messages, ${n} unread` : "Messages"}>
      <MessageCircle className="size-5" />
      {n ? <span className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-[#fd6600] px-1 text-center text-[11px] font-semibold text-[#0b2131]">{n > 99 ? "99+" : n}</span> : null}
    </Link>
  );
}
