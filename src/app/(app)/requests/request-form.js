"use client";

import Link from "next/link";
import { useActionState, useId, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { BudgetBar } from "@/components/budget-bar";
import { Icon } from "@/components/icon";
import { minorToInput, parseAmount, parseQuantity } from "@/lib/amount";
import { CATEGORIES } from "@/lib/categories";
import { formatMoney, formatPercent } from "@/lib/format";
import { saveRequestAction } from "@/server/requests/actions";

// Client Component: the items table changes as you type (rows, line totals,
// total, approval path), which needs state in the browser. Saving goes through
// a Server Action; the server validates everything again.

const fill = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? `{${key}}`));
const emptyItem = (key) => ({ key, description: "", quantity: "1", unitPrice: "" });

// The same rules as the server schema, for instant feedback. Returns { path: code }.
function validate(form, { submitting }) {
  const errors = {};
  if (!form.title.trim()) errors.title = "required";
  else if (form.title.trim().length > 200) errors.title = "too_long";
  if (!CATEGORIES.includes(form.category)) errors.category = "category";
  if (form.justification.trim().length > 4000) errors.justification = "too_long";
  else if (submitting && !form.justification.trim()) errors.justification = "justification_required";
  if (form.items.length === 0) errors.items = "no_items";
  form.items.forEach((item, i) => {
    if (!item.description.trim()) errors[`items.${i}.description`] = "required";
    else if (item.description.trim().length > 300) errors[`items.${i}.description`] = "too_long";
    if (parseQuantity(item.quantity) === null) errors[`items.${i}.quantity`] = "quantity";
    if (parseAmount(item.unitPrice) === null) errors[`items.${i}.unitPrice`] = "amount";
  });
  return errors;
}

function lineTotal(item) {
  const quantity = parseQuantity(item.quantity);
  const unit = parseAmount(item.unitPrice);
  return quantity === null || unit === null ? 0 : quantity * unit;
}

export function RequestForm({ labels, locale, department, initial, context, saved }) {
  const [state, formAction, pending] = useActionState(saveRequestAction, null);
  const [form, setForm] = useState(() => ({
    title: initial?.title ?? "",
    category: initial?.category ?? "",
    neededBy: initial?.neededBy ?? "",
    justification: initial?.justification ?? "",
    items: initial?.items?.length
      ? initial.items.map((item, index) => ({
          key: `item-${index}`,
          description: item.description,
          quantity: String(item.quantity),
          unitPrice: minorToInput(item.unitPriceMinor),
        }))
      : [emptyItem("item-0")],
  }));
  // Row keys must be the same on the server render and in the browser (hydration),
  // so they come from a counter, not from random ids.
  const nextKey = useRef(Math.max(1, initial?.items?.length ?? 0));
  // Errors show for a field once it was left (blur), or everywhere after a save attempt.
  const [touched, setTouched] = useState({});
  const [attempt, setAttempt] = useState(null); // "draft" | "submit" | null
  const problemsRef = useRef(null);
  const id = useId();

  const money = (minor) => formatMoney(minor, locale);
  const plural = (node, count, values) =>
    fill(node[new Intl.PluralRules(locale).select(count) === "one" ? "one" : "other"], { count, ...values });

  const total = form.items.reduce((sum, item) => sum + lineTotal(item), 0);
  const errors = validate(form, { submitting: attempt === "submit" });
  // Errors sent back by the server (if the browser checks were bypassed) also show.
  const serverFieldErrors = state?.fieldErrors ?? {};
  const errorFor = (path) => (touched[path] || attempt ? errors[path] : undefined) ?? serverFieldErrors[path];
  const shownErrors = Object.keys({ ...(attempt ? errors : {}), ...serverFieldErrors });

  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));
  const setItem = (index, field) => (event) =>
    setForm((f) => ({ ...f, items: f.items.map((item, i) => (i === index ? { ...item, [field]: event.target.value } : item)) }));
  const touch = (path) => () => setTouched((t) => ({ ...t, [path]: true }));
  const addItem = () => {
    const key = `item-${nextKey.current++}`;
    setForm((f) => ({ ...f, items: [...f.items, emptyItem(key)] }));
  };
  const removeItem = (index) => setForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== index) }));

  // Check in the browser first; the Server Action only runs when the form is clean.
  function onSubmit(event) {
    const intent = event.nativeEvent.submitter?.value === "submit" ? "submit" : "draft";
    setAttempt(intent);
    if (Object.keys(validate(form, { submitting: intent === "submit" })).length > 0) {
      event.preventDefault();
      requestAnimationFrame(() => problemsRef.current?.focus());
    }
  }

  const fieldName = (path) => {
    const [head, index, field] = path.split(".");
    return field ? fill(labels.fieldNames[field], { count: Number(index) + 1 }) : labels.fieldNames[head] ?? head;
  };

  const path = context.path?.filter((step) => total >= step.minTotalMinor) ?? null;
  const available = context.availableMinor;

  const inputClass = (path) =>
    `w-full rounded-md bg-surface px-md py-sm ${errorFor(path) ? "border-2 border-danger" : "border border-line-strong"}`;
  const describedBy = (path, help) => [help, errorFor(path) && `${id}-${path}-error`].filter(Boolean).join(" ") || undefined;
  const fieldError = (path) =>
    errorFor(path) ? (
      <p id={`${id}-${path}-error`} className="flex items-center gap-xs text-small text-danger">
        <Icon name="alert" className="size-3.5" />
        {labels.errors[errorFor(path)] ?? labels.errors.required}
      </p>
    ) : null;

  return (
    <form action={formAction} onSubmit={onSubmit} noValidate className="grid items-start gap-lg xl:grid-cols-[minmax(0,1fr)_340px]">
      <input type="hidden" name="number" value={initial?.number ?? ""} />
      <input type="hidden" name="expectedVersion" value={initial?.version ?? ""} />
      <input
        type="hidden"
        name="items"
        value={JSON.stringify(form.items.map(({ description, quantity, unitPrice }) => ({ description, quantity, unitPrice })))}
      />

      <div className="flex min-w-0 flex-col gap-lg">
        {saved && !state && (
          <p role="status" className="flex items-center gap-sm rounded-md bg-success-soft p-md text-small text-success">
            <Icon name="check" />
            {labels.saved}
          </p>
        )}
        {state?.error && (
          <p role="alert" className="flex items-start gap-sm rounded-md bg-danger-soft p-md text-small text-danger">
            <Icon name="alert" className="mt-px size-4" />
            {labels.serverErrors[state.error] ?? labels.serverErrors.invalid}
          </p>
        )}

        <section className="flex flex-col gap-lg rounded-lg border border-line bg-surface p-lg lg:p-xl">
          <h2 className="text-subheading font-medium">{labels.general}</h2>

          <div className="flex flex-col gap-xs">
            <label htmlFor={`${id}-title`} className="font-medium">{labels.title}</label>
            <input
              id={`${id}-title`}
              name="title"
              value={form.title}
              onChange={set("title")}
              onBlur={touch("title")}
              maxLength={200}
              required
              aria-invalid={errorFor("title") ? true : undefined}
              aria-describedby={describedBy("title", `${id}-title-help`)}
              className={inputClass("title")}
            />
            {fieldError("title")}
            <p id={`${id}-title-help`} className="text-small text-muted">{labels.titleHelp}</p>
          </div>

          <div className="grid gap-lg sm:grid-cols-2">
            <div className="flex flex-col gap-xs">
              <label htmlFor={`${id}-category`} className="font-medium">{labels.category}</label>
              <select
                id={`${id}-category`}
                name="category"
                value={form.category}
                onChange={set("category")}
                onBlur={touch("category")}
                required
                aria-invalid={errorFor("category") ? true : undefined}
                aria-describedby={describedBy("category", `${id}-category-help`)}
                className={inputClass("category")}
              >
                <option value="" disabled>{labels.categoryPlaceholder}</option>
                {CATEGORIES.map((code) => (
                  <option key={code} value={code}>{labels.categories[code]}</option>
                ))}
              </select>
              {fieldError("category")}
              <p id={`${id}-category-help`} className="text-small text-muted">{labels.categoryHelp}</p>
            </div>
            <div className="flex flex-col gap-xs">
              <label htmlFor={`${id}-needed`} className="font-medium">{labels.neededBy}</label>
              <input
                id={`${id}-needed`}
                name="neededBy"
                type="date"
                value={form.neededBy}
                onChange={set("neededBy")}
                aria-invalid={errorFor("neededBy") ? true : undefined}
                aria-describedby={describedBy("neededBy")}
                className={inputClass("neededBy")}
              />
              {fieldError("neededBy")}
            </div>
            <div className="flex flex-col gap-xs">
              <label htmlFor={`${id}-dept`} className="font-medium">{labels.department}</label>
              <input
                id={`${id}-dept`}
                value={department}
                readOnly
                aria-describedby={`${id}-dept-help`}
                className="w-full rounded-md border border-transparent bg-neutral-soft px-md py-sm"
              />
              <p id={`${id}-dept-help`} className="text-small text-muted">{labels.departmentHelp}</p>
            </div>
          </div>

          <div className="flex flex-col gap-xs">
            <label htmlFor={`${id}-justification`} className="font-medium">{labels.justification}</label>
            <textarea
              id={`${id}-justification`}
              name="justification"
              value={form.justification}
              onChange={set("justification")}
              onBlur={touch("justification")}
              maxLength={4000}
              rows={4}
              aria-invalid={errorFor("justification") ? true : undefined}
              aria-describedby={describedBy("justification", `${id}-justification-help`)}
              className={`min-h-24 ${inputClass("justification")}`}
            />
            {fieldError("justification")}
            <p id={`${id}-justification-help`} className="text-small text-muted">{labels.justificationHelp}</p>
          </div>
        </section>

        <section className="flex flex-col gap-md rounded-lg border border-line bg-surface p-lg lg:p-xl">
          <div className="flex items-center gap-md">
            <h2 className="flex-1 text-subheading font-medium">{labels.items}</h2>
            <p className="text-small text-muted">{labels.amountsIn}</p>
          </div>

          {/* Column headings, from tablet width; on phones each field has its own label. */}
          <div aria-hidden="true" className="hidden gap-md border-b border-line pb-sm text-label font-medium uppercase text-muted md:flex">
            <span className="flex-1">{labels.description}</span>
            <span className="w-22.5">{labels.quantity}</span>
            <span className="w-37.5">{labels.unitPrice}</span>
            <span className="w-35 text-right">{labels.lineTotal}</span>
            <span className="w-10" />
          </div>

          <ol className="flex flex-col gap-md">
            {form.items.map((item, index) => {
              const n = index + 1;
              const p = (field) => `items.${index}.${field}`;
              return (
                <li key={item.key} className="grid grid-cols-[1fr_1fr_40px] items-start gap-sm border-b border-line pb-md last:border-b-0 md:flex md:gap-md md:border-0 md:pb-0">
                  <div className="col-span-2 flex flex-col gap-xs md:flex-1">
                    <label htmlFor={`${id}-${item.key}-d`} className="text-small font-medium md:sr-only">
                      {fill(labels.itemLabel, { count: n })} · {labels.description}
                    </label>
                    <input
                      id={`${id}-${item.key}-d`}
                      value={item.description}
                      onChange={setItem(index, "description")}
                      onBlur={touch(p("description"))}
                      maxLength={300}
                      aria-invalid={errorFor(p("description")) ? true : undefined}
                      aria-describedby={describedBy(p("description"))}
                      className={inputClass(p("description"))}
                    />
                    {fieldError(p("description"))}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(index)}
                    aria-label={fill(labels.removeItem, { count: n })}
                    className="col-start-3 row-start-1 mt-6 flex h-10 w-10 items-center justify-center rounded-md text-ink hover:bg-neutral-soft md:order-last md:mt-0"
                  >
                    <Icon name="x" />
                  </button>
                  <div className="flex flex-col gap-xs md:w-22.5">
                    <label htmlFor={`${id}-${item.key}-q`} className="text-small font-medium md:sr-only">
                      {labels.quantity}<span className="sr-only"> · {fill(labels.itemLabel, { count: n })}</span>
                    </label>
                    <input
                      id={`${id}-${item.key}-q`}
                      inputMode="numeric"
                      value={item.quantity}
                      onChange={setItem(index, "quantity")}
                      onBlur={touch(p("quantity"))}
                      aria-invalid={errorFor(p("quantity")) ? true : undefined}
                      aria-describedby={describedBy(p("quantity"))}
                      className={`text-right font-mono text-mono ${inputClass(p("quantity"))}`}
                    />
                    {fieldError(p("quantity"))}
                  </div>
                  <div className="flex flex-col gap-xs md:w-37.5">
                    <label htmlFor={`${id}-${item.key}-u`} className="text-small font-medium md:sr-only">
                      {labels.unitPrice}<span className="sr-only"> · {fill(labels.itemLabel, { count: n })}</span>
                    </label>
                    <input
                      id={`${id}-${item.key}-u`}
                      inputMode="decimal"
                      placeholder="0.00"
                      value={item.unitPrice}
                      onChange={setItem(index, "unitPrice")}
                      onBlur={touch(p("unitPrice"))}
                      aria-invalid={errorFor(p("unitPrice")) ? true : undefined}
                      aria-describedby={describedBy(p("unitPrice"))}
                      className={`text-right font-mono text-mono ${inputClass(p("unitPrice"))}`}
                    />
                    {fieldError(p("unitPrice"))}
                  </div>
                  <p className="col-span-3 flex justify-between font-mono text-mono font-medium md:w-35 md:justify-end md:pt-2.5">
                    <span className="font-sans text-small font-normal text-muted md:hidden">{labels.lineTotal}</span>
                    {money(lineTotal(item))}
                  </p>
                </li>
              );
            })}
          </ol>
          {fieldError("items")}

          <button
            type="button"
            onClick={addItem}
            disabled={form.items.length >= 50}
            className="flex items-center gap-sm self-start rounded-md px-lg py-sm font-medium text-brand hover:bg-brand-soft disabled:text-muted"
          >
            <Icon name="plus" />
            {labels.addItem}
          </button>
        </section>

        <div className="flex flex-col-reverse gap-md sm:flex-row sm:items-center">
          <Link href="/requests" className="rounded-md px-lg py-sm text-center font-medium text-brand hover:bg-brand-soft">
            {labels.cancel}
          </Link>
          <div className="hidden flex-1 sm:block" />
          <button
            type="submit"
            name="intent"
            value="draft"
            disabled={pending}
            className="min-h-11 rounded-md border border-line-strong bg-surface px-lg py-sm font-medium hover:bg-neutral-soft disabled:opacity-60"
          >
            {pending && attempt === "draft" ? labels.saving : labels.saveDraft}
          </button>
          <button
            type="submit"
            name="intent"
            value="submit"
            disabled={pending}
            className="flex min-h-11 items-center justify-center gap-sm rounded-md bg-brand px-lg py-sm font-medium text-brand-ink hover:bg-brand/90 disabled:opacity-60"
          >
            <Icon name="check" />
            {pending && attempt === "submit" ? labels.saving : labels.submit}
          </button>
        </div>
      </div>

      <aside className="flex flex-col gap-lg">
        <section aria-live="polite" className="flex flex-col gap-sm rounded-lg border border-line bg-surface px-xl py-lg">
          <p className="text-small text-muted">{labels.total}</p>
          <p className="text-display font-semibold">{money(total)} MAD</p>
          <p className="text-small text-muted">{plural(labels.itemCount, form.items.length)}</p>
          <div className="h-px bg-line" />
          {available === null ? (
            <p className="text-small text-muted">{labels.budgetNone}</p>
          ) : (
            <>
              <p className="text-small text-muted">{fill(labels.budgetAvailable, { department })}</p>
              <p className="font-mono text-mono font-medium">{money(available)} MAD</p>
              <BudgetBar amountMinor={Math.max(available, total)} committedMinor={0} extraMinor={total} />
              <p className={`text-small ${total > available ? "text-danger" : "text-muted"}`}>
                {total > available
                  ? labels.budgetOver
                  : fill(labels.budgetShare, { percent: formatPercent(available > 0 ? Math.round((total / available) * 100) : 0, locale) })}
              </p>
            </>
          )}
        </section>

        <section className="flex flex-col gap-md rounded-lg border border-line bg-surface px-xl py-lg">
          <div>
            <h2 className="text-subheading font-medium">{labels.path}</h2>
            <p className="text-small text-muted">{labels.pathHelp}</p>
          </div>
          {path ? (
            <ol className="flex flex-col gap-md">
              {path.map((step) => (
                <li key={step.kind} className="flex items-center gap-sm">
                  <Avatar name={step.kind === "FINANCE" ? labels.pathFinance : step.name} />
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{step.kind === "FINANCE" ? labels.pathFinance : step.name}</span>
                    <span className="truncate text-small text-muted">
                      {fill(labels.kinds[step.kind], { amount: money(step.minTotalMinor) })}
                      {step.kind === "FINANCE" && step.name ? ` · ${step.name}` : ""}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-small text-danger">{labels.pathNone}</p>
          )}
        </section>

        {shownErrors.length > 0 && (
          <div ref={problemsRef} tabIndex={-1} role="alert" className="flex items-start gap-sm rounded-md bg-danger-soft p-md text-small text-danger">
            <Icon name="alert" className="mt-px size-4" />
            <p>{plural(labels.problems, shownErrors.length, { list: shownErrors.map(fieldName).join(", ") })}</p>
          </div>
        )}
      </aside>
    </form>
  );
}