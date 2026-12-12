import "server-only";
import { cache } from "react";
import { requireUser } from "@/server/auth/current-user";
import { countUnreadNotifications } from "@/server/requests/queries";

// What every signed-in page shows around its content (sidebar, top bar, menu).
// cache(): the layout and the page share one load per request.
export const getShellData = cache(async () => {
  const user = await requireUser(); // redirects to /login when signed out
  const unread = await countUnreadNotifications(user);
  return { user, unread };
});