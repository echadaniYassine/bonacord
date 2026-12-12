// canViewRequest() from rbac.js written as a SQL condition, so lists and
// counts only ever load rows the user may see (filtering in JavaScript after
// loading everything would leak through counts and pagination).
// tests/integration/visibility.test.js checks both versions agree on real data.
//
// Returns { sql, params }. `alias` is the requests table alias; `offset` is the
// number of parameters already used by the caller, so placeholders continue at $offset+1.
export function visibleRequestsWhere(user, { alias = "r", offset = 0 } = {}) {
  const p = (n) => `$${offset + n}`;
  if (!user?.active) return { sql: "false", params: [] };

  switch (user.role) {
    case "DIRECTOR":
    case "FINANCE":
    case "ADMIN":
      // everything except other people's drafts
      return { sql: `(${alias}.status <> 'DRAFT' OR ${alias}.requester_id = ${p(1)})`, params: [user.id] };
    case "MANAGER":
      return {
        sql: `(${alias}.requester_id = ${p(1)} OR (${alias}.department_id = ${p(2)} AND ${alias}.status <> 'DRAFT'))`,
        params: [user.id, user.departmentId],
      };
    case "EMPLOYEE":
      return { sql: `${alias}.requester_id = ${p(1)}`, params: [user.id] };
    default:
      return { sql: "false", params: [] };
  }
}