import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { formatManila } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  EmailPreferencesForm,
  MarkAllReadButton,
  OpenNotificationButton,
} from "@/modules/notifications/components/notification-list-actions";
import { relativeTime } from "@/modules/notifications/components/relative-time";
import {
  EMAIL_PREFERENCE_KINDS,
  emailPreferences,
  listNotifications,
} from "@/modules/notifications/queries";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { user } = await requireUser({ path: "/notifications" });
  const { page: raw } = await searchParams;
  const page = Math.max(1, Number(raw) || 1);
  const [{ rows, total, pages }, prefs] = await Promise.all([
    listNotifications(user.id, page),
    emailPreferences(user.id),
  ]);
  const anyUnread = rows.some((r) => !r.readAt);
  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1fr_18rem]">
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">Notifications</h1>
            <p className="text-sm text-muted-foreground">{total} in total</p>
          </div>
          <MarkAllReadButton disabled={!anyUnread} />
        </div>
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {rows.length ? (
            rows.map((n) => (
              <li key={n.id}>
                <OpenNotificationButton
                  id={n.id}
                  className={cn(
                    "flex w-full gap-3 px-4 py-3 text-left outline-none hover:bg-muted focus-visible:bg-muted",
                    !n.readAt && "bg-primary/5",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      n.readAt ? "bg-transparent" : "bg-primary",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block", !n.readAt && "font-semibold")}>{n.title}</span>
                    {n.body ? (
                      <span className="block text-sm text-muted-foreground">{n.body}</span>
                    ) : null}
                    <span
                      className="mt-0.5 block text-xs text-muted-foreground"
                      title={formatManila(n.createdAt, "MMM d, yyyy · h:mm a")}
                    >
                      {relativeTime(n.createdAt)}
                    </span>
                  </span>
                  {!n.readAt ? <span className="sr-only">Unread</span> : null}
                </OpenNotificationButton>
              </li>
            ))
          ) : (
            <li className="p-10 text-center text-sm text-muted-foreground">
              No notifications yet.
            </li>
          )}
        </ul>
        {pages > 1 ? (
          <nav aria-label="Pages" className="flex items-center justify-between text-sm">
            {page > 1 ? (
              <Link
                className="font-medium hover:underline"
                href={`/notifications?page=${page - 1}`}
              >
                ← Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted-foreground">
              Page {page} of {pages}
            </span>
            {page < pages ? (
              <Link
                className="font-medium hover:underline"
                href={`/notifications?page=${page + 1}`}
              >
                Older →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>
      <aside>
        <Card>
          <CardHeader>
            <CardTitle>Email preferences</CardTitle>
            <CardDescription>
              Choose what also reaches your inbox. In-app notifications always show.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmailPreferencesForm kinds={EMAIL_PREFERENCE_KINDS} prefs={prefs} />
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
