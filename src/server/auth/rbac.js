// Role-based access rules as pure functions: no database, no Next.js.
// Every Server Action and route handler calls these with the user loaded
// from the session (never with ids sent by the browser), so a rule holds
// even if a button is shown by mistake.
// Who may approve, reject, return, cancel or order a request is decided by
// the workflow (src/server/workflow/machine.js), from the request's own
// approval steps: these rules cover what each role may see and manage.

export const ROLES = Object.freeze(["EMPLOYEE", "MANAGER", "DIRECTOR", "FINANCE", "ADMIN"]);
const ORG_WIDE = ["DIRECTOR", "FINANCE", "ADMIN"];

const isActive = (user) => Boolean(user?.active);
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const ownsRequest = (user, request) => sameId(user.id, request.requesterId);
const inDepartment = (user, departmentId) => sameId(user.departmentId, departmentId);

// Seeing a request: the requester, their department's manager, and the
// org-wide roles (director, finance, admin). A draft is private to its
// requester until it is submitted.
// The same rule exists as SQL in src/server/requests/visibility.js
// (tests/integration/visibility.test.js checks that both agree).
export function canViewRequest(user, request) {
  if (!isActive(user)) return false;
  if (request.status === "DRAFT") return ownsRequest(user, request);
  switch (user.role) {
    case "DIRECTOR":
    case "FINANCE":
    case "ADMIN":
      return true;
    case "MANAGER":
      return ownsRequest(user, request) || inDepartment(user, request.departmentId);
    case "EMPLOYEE":
      return ownsRequest(user, request);
    default:
      return false;
  }
}

// Buying for a department needs a department: employees and managers.
export function canCreateRequest(user) {
  return isActive(user) && ["EMPLOYEE", "MANAGER"].includes(user.role) && user.departmentId != null;
}

// Roles that can be asked to approve: line managers, directors, finance.
// (Whether they approve a given request is decided by its approval steps.)
export function canApprove(user) {
  return isActive(user) && ["MANAGER", "DIRECTOR", "FINANCE"].includes(user.role);
}

// Only the requester edits, submits or cancels their own request.
export function canActAsRequester(user, request) {
  return isActive(user) && ownsRequest(user, request);
}

// Budgets: org-wide roles see all; a manager sees only their department's.
export function canViewBudget(user, departmentId) {
  if (!isActive(user)) return false;
  if (ORG_WIDE.includes(user.role)) return true;
  return user.role === "MANAGER" && inDepartment(user, departmentId);
}

export function canViewReports(user) {
  return isActive(user) && ORG_WIDE.includes(user.role);
}

// Users, departments, reporting lines, budgets and approval rules.
export function canManageOrganization(user) {
  return isActive(user) && user.role === "ADMIN";
}

export function canViewAuditLog(user) {
  return isActive(user) && user.role === "ADMIN";
}