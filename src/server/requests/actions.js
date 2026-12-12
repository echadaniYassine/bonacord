"use server";

import { redirect } from "next/navigation";
import { tx } from "@/lib/db";
import { requireUser } from "@/server/auth/current-user";
import { fieldErrorsOf, readRequestForm, requestInput } from "./schema";
import { commitIfOk, saveRequest } from "./service";

// Server Action behind the request form ("Save draft" and "Submit for approval").
// Runs on the server: the user comes from the session cookie, the input is
// re-validated with Zod, and the whole save runs in one transaction.
// Returns an error state for useActionState, or redirects when it worked.
export async function saveRequestAction(_previous, formData) {
  const user = await requireUser();

  const parsed = requestInput.safeParse(readRequestForm(formData));
  if (!parsed.success) {
    return { ok: false, error: "invalid", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const result = await commitIfOk(tx, (db) => saveRequest(db, user, parsed.data));
  if (!result.ok) return { ok: false, error: result.error };

  // redirect() must be called outside try/catch: it works by throwing.
  if (parsed.data.intent === "submit") redirect(`/requests?submitted=${result.number}`);
  redirect(`/requests/${result.number}/edit?saved=1`);
}