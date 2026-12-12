import { describe, expect, it } from "vitest";
import {
  canActAsRequester,
  canApprove,
  canCreateRequest,
  canManageOrganization,
  canViewAuditLog,
  canViewBudget,
  canViewReports,
  canViewRequest,
} from "@/server/auth/rbac";

const HR = 1;
const IT = 2;
const user = (id, role, departmentId, active = true) => ({
  id,
  role,
  departmentId,
  active,
});

const employee = user(10, "EMPLOYEE", HR);
const colleague = user(11, "EMPLOYEE", HR);
const otherDeptEmployee = user(12, "EMPLOYEE", IT);
const manager = user(20, "MANAGER", HR);
const otherManager = user(21, "MANAGER", IT);
const finance = user(30, "FINANCE", null);
const admin = user(40, "ADMIN", null);
const director = user(50, "DIRECTOR", null);
const inactiveManager = user(22, "MANAGER", HR, false);

const employeeRequest = { requesterId: 10, departmentId: HR };

// [description, rule, user, request or argument, expected]
const cases = [
  [
    "requester sees own request",
    canViewRequest,
    employee,
    employeeRequest,
    true,
  ],
  [
    "colleague cannot see another employee's request",
    canViewRequest,
    colleague,
    employeeRequest,
    false,
  ],
  [
    "employee of another department cannot see it",
    canViewRequest,
    otherDeptEmployee,
    employeeRequest,
    false,
  ],
  [
    "manager sees requests of own department",
    canViewRequest,
    manager,
    employeeRequest,
    true,
  ],
  [
    "manager cannot see another department's requests",
    canViewRequest,
    otherManager,
    employeeRequest,
    false,
  ],
  [
    "finance sees every request",
    canViewRequest,
    finance,
    employeeRequest,
    true,
  ],
  ["admin sees every request", canViewRequest, admin, employeeRequest, true],
  [
    "director sees every request",
    canViewRequest,
    director,
    employeeRequest,
    true,
  ],
  [
    "inactive user sees nothing",
    canViewRequest,
    inactiveManager,
    employeeRequest,
    false,
  ],
  [
    "nobody signed in sees nothing",
    canViewRequest,
    null,
    employeeRequest,
    false,
  ],

  [
    "a draft is visible to its requester",
    canViewRequest,
    employee,
    { ...employeeRequest, status: "DRAFT" },
    true,
  ],
  [
    "a draft is hidden from the manager",
    canViewRequest,
    manager,
    { ...employeeRequest, status: "DRAFT" },
    false,
  ],
  [
    "a draft is hidden from finance",
    canViewRequest,
    finance,
    { ...employeeRequest, status: "DRAFT" },
    false,
  ],
  [
    "a draft is hidden from the director",
    canViewRequest,
    director,
    { ...employeeRequest, status: "DRAFT" },
    false,
  ],
  ["manager approves", canApprove, manager, undefined, true],
  ["director approves", canApprove, director, undefined, true],
  ["finance approves", canApprove, finance, undefined, true],
  ["employee does not approve", canApprove, employee, undefined, false],
  ["admin does not approve", canApprove, admin, undefined, false],
  [
    "inactive manager does not approve",
    canApprove,
    inactiveManager,
    undefined,
    false,
  ],

  [
    "employee can create a request",
    canCreateRequest,
    employee,
    undefined,
    true,
  ],
  ["manager can create a request", canCreateRequest, manager, undefined, true],
  [
    "finance cannot create a request (no department)",
    canCreateRequest,
    finance,
    undefined,
    false,
  ],
  ["admin cannot create a request", canCreateRequest, admin, undefined, false],
  [
    "director cannot create a request (no department)",
    canCreateRequest,
    director,
    undefined,
    false,
  ],

  [
    "requester acts on own request",
    canActAsRequester,
    employee,
    employeeRequest,
    true,
  ],
  [
    "manager cannot act as the requester",
    canActAsRequester,
    manager,
    employeeRequest,
    false,
  ],

  ["finance sees any budget", canViewBudget, finance, IT, true],
  ["admin sees any budget", canViewBudget, admin, IT, true],
  ["director sees any budget", canViewBudget, director, IT, true],
  ["manager sees own department budget", canViewBudget, manager, HR, true],
  [
    "manager cannot see another department budget",
    canViewBudget,
    manager,
    IT,
    false,
  ],
  ["employee cannot see budgets", canViewBudget, employee, HR, false],

  ["finance sees reports", canViewReports, finance, undefined, true],
  ["admin sees reports", canViewReports, admin, undefined, true],
  ["director sees reports", canViewReports, director, undefined, true],
  ["manager cannot see reports", canViewReports, manager, undefined, false],
  ["employee cannot see reports", canViewReports, employee, undefined, false],

  [
    "admin manages the organization",
    canManageOrganization,
    admin,
    undefined,
    true,
  ],
  [
    "finance cannot manage the organization",
    canManageOrganization,
    finance,
    undefined,
    false,
  ],
  [
    "manager cannot manage the organization",
    canManageOrganization,
    manager,
    undefined,
    false,
  ],
  [
    "director cannot manage the organization",
    canManageOrganization,
    director,
    undefined,
    false,
  ],

  ["admin sees the audit log", canViewAuditLog, admin, undefined, true],
  [
    "finance cannot see the audit log",
    canViewAuditLog,
    finance,
    undefined,
    false,
  ],
  [
    "employee cannot see the audit log",
    canViewAuditLog,
    employee,
    undefined,
    false,
  ],
];

describe("RBAC rules", () => {
  it.each(cases)("%s", (_name, rule, who, arg, expected) => {
    expect(rule(who, arg)).toBe(expected);
  });

  it("compares ids by value, so a bigint id from pg (a string) still matches", () => {
    expect(canActAsRequester({ ...employee, id: "10" }, employeeRequest)).toBe(
      true,
    );
    expect(
      canViewRequest({ ...manager, departmentId: "1" }, employeeRequest),
    ).toBe(true);
  });
});
