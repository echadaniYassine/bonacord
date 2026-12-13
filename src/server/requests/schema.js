import { z } from "zod";
import { parseAmount, parseQuantity } from "@/lib/amount";
import { CATEGORIES } from "@/lib/categories";

// What the request form may send. Everything is re-checked here on the server:
// the browser's own checks only make the form friendlier.
// Error messages are codes; the form translates them (i18n "requestForm.errors").

export const MAX_ITEMS = 50;

const item = z.object({
  description: z.string().trim().min(1, "required").max(300, "too_long"),
  quantity: z.string().transform((value, ctx) => {
    const n = parseQuantity(value);
    if (n === null) ctx.addIssue({ code: "custom", message: "quantity" });
    return n;
  }),
  unitPrice: z.string().transform((value, ctx) => {
    const minor = parseAmount(value);
    if (minor === null) ctx.addIssue({ code: "custom", message: "amount" });
    return minor;
  }),
});

export const requestInput = z.object({
  intent: z.enum(["draft", "submit"]),
  number: z.string().regex(/^DA-\d{4}-\d{4,}$/).optional(), // present when editing
  expectedVersion: z.coerce.number().int().min(1).optional(),
  title: z.string().trim().min(1, "required").max(200, "too_long"),
  category: z.enum(CATEGORIES, { error: "category" }),
  neededBy: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))), "date")
    .transform((v) => v || null),
  justification: z.string().trim().max(4000, "too_long"),
  items: z.array(item).min(1, "no_items").max(MAX_ITEMS, "too_many_items"),
});

// FormData -> plain object. Items arrive as one JSON field built by the form.
export function readRequestForm(formData) {
  let items = [];
  try {
    const parsed = JSON.parse(String(formData.get("items") ?? "[]"));
    if (Array.isArray(parsed)) {
      items = parsed.map((row) => ({
        description: String(row?.description ?? ""),
        quantity: String(row?.quantity ?? ""),
        unitPrice: String(row?.unitPrice ?? ""),
      }));
    }
  } catch {
    items = null; // reported as invalid below
  }
  const text = (name) => String(formData.get(name) ?? "");
  return {
    intent: text("intent"),
    number: text("number") || undefined,
    expectedVersion: text("expectedVersion") || undefined,
    title: text("title"),
    category: text("category"),
    neededBy: text("neededBy"),
    justification: text("justification"),
    items,
  };
}

// Zod issues -> { "title": "required", "items.2.quantity": "quantity" }.
export function fieldErrorsOf(error) {
  const out = {};
  for (const issue of error.issues) {
    const path = issue.path.join(".") || "form";
    out[path] ??= issue.message;
  }
  return out;
}
// What the decision buttons may send. The action is one of a fixed list; who may
// do it is decided on the server from the session and the request's steps.
export const decisionInput = z.object({
  number: z.string().regex(/^DA-\d{4}-\d{4,}$/),
  action: z.enum(["APPROVE", "RETURN", "REJECT", "CANCEL"]),
  expectedVersion: z.coerce.number().int().min(1),
  comment: z.string().trim().max(2000, "too_long"),
  // Where to go back after the decision: the request page, or the Approvals list.
  // A fixed list, never a URL from the browser (that would allow open redirects).
  from: z.enum(["request", "inbox"]).catch("request"),
});

export function readDecisionForm(formData) {
  const text = (name) => String(formData.get(name) ?? "");
  return {
    number: text("number"),
    action: text("action"),
    expectedVersion: text("expectedVersion"),
    comment: text("comment"),
    from: text("from"),
  };
}
// "Issue purchase order" on the request page (finance).
export const orderInput = z.object({
  number: z.string().regex(/^DA-\d{4}-\d{4,}$/),
  expectedVersion: z.coerce.number().int().min(1),
});