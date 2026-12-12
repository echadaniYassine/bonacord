"use server";

import { redirect } from "next/navigation";
import { tx } from "@/lib/db";
import { requireUser } from "@/server/auth/current-user";
import { decisionInput, fieldErrorsOf, readDecisionForm, readRequestForm, requestInput } from "./schema";
import { commitIfOk, decideRequest, saveRequest } from "./service";

// Server Actions: they run on the server. The user comes from the session
// cookie, the input is re-validated with Zod, and each change runs in one
// transaction. They return an error state for useActionState, or redirect.
// (redirect() works by throwing, so it is never inside a try/catch.)

// "Save draft" and "Submit for approval" on the request form.
export async function saveRequestAction(_previous, formData) {
  const user = await requireUser();

  const parsed = requestInput.safeParse(readRequestForm(formData));
  if (!parsed.success) {
    return { ok: false, error: "invalid", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const result = await commitIfOk(tx, (db) => saveRequest(db, user, parsed.data));
  if (!result.ok) return { ok: false, error: result.error };

  if (parsed.data.intent === "submit") redirect(`/requests/${result.number}?done=SUBMIT`);
  redirect(`/requests/${result.number}/edit?saved=1`);
}

// Approve, return, reject (approvers) and cancel (requester) on the request page.
export async function decideAction(_previous, formData) {
  const user = await requireUser();

  const parsed = decisionInput.safeParse(readDecisionForm(formData));
  if (!parsed.success) return { ok: false, error: "invalid" };

  const result = await commitIfOk(tx, (db) => decideRequest(db, user, parsed.data));
  if (!result.ok) return { ok: false, error: result.error };

  const { action, from } = parsed.data;
  if (from === "inbox") redirect(`/approvals?done=${action}&number=${result.number}`);
  redirect(`/requests/${result.number}?done=${action}`);
}