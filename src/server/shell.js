import "server-only";
import { cache } from "react";
import { requireUser } from "@/server/auth/current-user";
import { countAwaitingMyDecision, countUnreadNotifications } from "@/server/requests/queries";

// What every signed-in page shows around its content (sidebar, top bar, menu):
// the user, unread notifications, and how many requests wait for their decision.
// cache(): the layout and the page share one load per request.
export const getShellData = cache(async () => {
  const user = await requireUser(); // redirects to /login when signed out
  const [unread, awaiting] = await Promise.all([countUnreadNotifications(user), countAwaitingMyDecision(user)]);
  return { user, unread, awaiting };
});