import "server-only";
import { redirect } from "next/navigation";
import { getSessionUser } from "./session";

// Data Access Layer entry point: pages and Server Actions get the user here,
// never from a hidden form field or a URL parameter.
export async function requireUser() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export class ForbiddenError extends Error {
  constructor(message = "forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}

// For Server Actions: throws if a rule from rbac.js says no.
export function assertAllowed(allowed) {
  if (!allowed) throw new ForbiddenError();
}
