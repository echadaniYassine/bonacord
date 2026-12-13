import { canApprove, canCreateRequest, canViewAuditLog, canViewReports } from "@/server/auth/rbac";

// Which navigation entries a user sees. Pages that do not exist yet are not
// listed; each milestone adds its entry here (budgets come later).
// awaiting: requests waiting for this user's decision, shown as a count.
export function navItemsFor(user, { awaiting = 0 } = {}) {
  const items = [{ href: "/", icon: "home", key: "dashboard", exact: true }];
  if (canCreateRequest(user)) {
    items.push({ href: "/requests/new", icon: "filePlus", key: "newRequest", exact: true });
    items.push({ href: "/requests", icon: "list", key: "myRequests", exclude: "/requests/new" });
  }
  if (canApprove(user)) items.push({ href: "/approvals", icon: "inbox", key: "approvals", count: awaiting });
  if (canViewReports(user)) items.push({ href: "/reports", icon: "chart", key: "reports" });
  if (canViewAuditLog(user)) items.push({ href: "/audit", icon: "clock", key: "auditLog" });
  return items;
}