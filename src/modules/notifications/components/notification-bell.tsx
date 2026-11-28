import { bellData } from "../queries";

import { NotificationBellClient } from "./notification-bell-client";

/** Top-bar bell: unread count + latest 10. Refreshes every 60 s on the client. */
export async function NotificationBell({ userId }: { userId: string }) {
  const initial = await bellData(userId);
  return <NotificationBellClient initial={initial} />;
}
