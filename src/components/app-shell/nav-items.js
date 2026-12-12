import { canCreateRequest } from "@/server/auth/rbac";

// Which navigation entries a user sees. Pages that do not exist yet are not
// listed; each milestone adds its entry here (new request, approvals, budgets, reports).
export function navItemsFor(user) {
  const items = [{ href: "/", icon: "home", key: "dashboard", exact: true }];
  if (canCreateRequest(user)) {
    items.push({ href: "/requests/new", icon: "filePlus", key: "newRequest", exact: true });
    items.push({ href: "/requests", icon: "list", key: "myRequests", exclude: "/requests/new" });
  }
  return items;
}