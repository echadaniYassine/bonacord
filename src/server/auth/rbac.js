// Role-based access rules as pure functions: no database, no Next.js.
// Every Server Action and route handler calls these with the user loaded
// from the session (never with ids sent by the browser), so a rule holds
// even if a button is shown by mistake. Workflow states (which transition
// is legal from which status) live in the state machine, milestone 4.

export const ROLES = Object.freeze(["EMPLOYEE", "MANAGER", "FINANCE", "ADMIN"]);

const isActive = (user) => Boolean(user?.active);
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const ownsRequest = (user, request) => sameId(user.id, request.requesterId);
const inDepartment = (user, departmentId) => sameId(user.departmentId, departmentId);

// Seeing a request: the requester, their department's manager, finance and admin.
export function canViewRequest(user, request) {
  if (!isActive(user)) return false;
  switch (user.role) {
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

// Only the requester edits, submits or cancels their own request.
export function canActAsRequester(user, request) {
  return isActive(user) && ownsRequest(user, request);
}

// Manager step: a manager of the request's department, never on their own request.
export function canDecideAsManager(user, request) {
  return (
    isActive(user) &&
    user.role === "MANAGER" &&
    inDepartment(user, request.departmentId) &&
    !ownsRequest(user, request)
  );
}

// Finance step: finance only (a manager cannot approve as finance), never their own request.
export function canDecideAsFinance(user, request) {
  return isActive(user) && user.role === "FINANCE" && !ownsRequest(user, request);
}

export function canIssuePurchaseOrder(user) {
  return isActive(user) && user.role === "FINANCE";
}

// Budgets: finance and admin see all; a manager sees only their department's.
export function canViewBudget(user, departmentId) {
  if (!isActive(user)) return false;
  if (["FINANCE", "ADMIN"].includes(user.role)) return true;
  return user.role === "MANAGER" && inDepartment(user, departmentId);
}

export function canViewReports(user) {
  return isActive(user) && ["FINANCE", "ADMIN"].includes(user.role);
}

// Users, departments, budgets and thresholds.
export function canManageOrganization(user) {
  return isActive(user) && user.role === "ADMIN";
}

export function canViewAuditLog(user) {
  return isActive(user) && user.role === "ADMIN";
}
