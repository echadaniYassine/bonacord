"use client";

import { useActionState, useId, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { decideAction, orderAction } from "@/server/requests/actions";

// Client Components for the buttons on the request page. Each one is a <form>
// that calls the decideAction Server Action through useActionState (pending
// state + the error it returns). The server checks everything again: who may
// act, the request's status and version, the comment and the budget.

function ErrorBox({ code, errors }) {
  if (!code) return null;
  return (
    <p role="alert" className="flex items-start gap-sm rounded-md bg-danger-soft p-md text-small text-danger">
      <Icon name="alert" className="mt-px size-4" />
      {errors[code] ?? errors.invalid}
    </p>
  );
}

// The fields every decision sends: which request, and the version the user saw
// (if someone acted in the meantime the server answers "stale").
function HiddenFields({ number, version }) {
  return (
    <>
      <input type="hidden" name="number" value={number} />
      <input type="hidden" name="expectedVersion" value={version} />
    </>
  );
}

// Approve / Return for changes / Reject, for the person whose turn it is.
export function DecisionForm({ number, version, labels, errors }) {
  const [state, formAction, pending] = useActionState(decideAction, null);
  const [comment, setComment] = useState("");
  const [localError, setLocalError] = useState(null);
  const id = useId();

  // Same rule as the server: rejecting or returning needs a reason.
  function onSubmit(event) {
    const action = event.nativeEvent.submitter?.value;
    if (action !== "APPROVE" && !comment.trim()) {
      event.preventDefault();
      setLocalError("comment_required");
      return;
    }
    setLocalError(null);
  }

  const error = localError ?? state?.error;
  return (
    <form action={formAction} onSubmit={onSubmit} noValidate className="flex flex-col gap-md">
      <HiddenFields number={number} version={version} />
      <ErrorBox code={error} errors={errors} />
      <div className="flex flex-col gap-xs">
        <label htmlFor={`${id}-comment`} className="font-medium">{labels.comment}</label>
        <textarea
          id={`${id}-comment`}
          name="comment"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={labels.placeholder}
          maxLength={2000}
          aria-describedby={`${id}-help`}
          aria-invalid={localError === "comment_required" || undefined}
          className={`min-h-20 w-full rounded-md border bg-surface px-md py-sm ${
            localError === "comment_required" ? "border-danger" : "border-line-strong"
          }`}
        />
        <p id={`${id}-help`} className="text-small text-muted">{labels.commentHelp}</p>
      </div>
      <button
        type="submit"
        name="action"
        value="APPROVE"
        disabled={pending}
        className="flex min-h-11 items-center justify-center gap-sm rounded-md bg-success px-lg py-sm font-medium text-brand-ink hover:bg-success/90 disabled:opacity-60"
      >
        <Icon name="check" />
        {pending ? labels.working : labels.approve}
      </button>
      <div className="grid grid-cols-2 gap-sm">
        <button
          type="submit"
          name="action"
          value="RETURN"
          disabled={pending}
          className="flex min-h-11 items-center justify-center gap-sm rounded-md border border-line-strong bg-surface px-md py-sm font-medium hover:bg-neutral-soft disabled:opacity-60"
        >
          <Icon name="back" />
          {labels.return}
        </button>
        <button
          type="submit"
          name="action"
          value="REJECT"
          disabled={pending}
          className="flex min-h-11 items-center justify-center gap-sm rounded-md border border-danger bg-surface px-md py-sm font-medium text-danger hover:bg-danger-soft disabled:opacity-60"
        >
          <Icon name="x" />
          {labels.reject}
        </button>
      </div>
    </form>
  );
}

// Cancel, behind a <details> so it takes two clicks (no browser dialog).
// The requester may give a reason; finance cancelling an approved request must.
export function CancelForm({ number, version, labels, errors, reasonRequired = false }) {
  const [state, formAction, pending] = useActionState(decideAction, null);
  const [comment, setComment] = useState("");
  const [localError, setLocalError] = useState(null);
  const id = useId();
  const details = useRef(null);

  function onSubmit(event) {
    if (reasonRequired && !comment.trim()) {
      event.preventDefault();
      setLocalError("comment_required");
      return;
    }
    setLocalError(null);
  }

  const error = localError ?? state?.error;
  return (
    <details ref={details} open={Boolean(error) || undefined} className="group rounded-md">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-sm rounded-md border border-line-strong bg-surface px-lg py-sm font-medium text-danger hover:bg-danger-soft group-open:hidden">
        <Icon name="slash" />
        {labels.cancel}
      </summary>
      <form action={formAction} onSubmit={onSubmit} noValidate className="flex flex-col gap-md rounded-md border border-danger p-md">
        <HiddenFields number={number} version={version} />
        <input type="hidden" name="action" value="CANCEL" />
        <p className="text-small">{labels.cancelHelp}</p>
        <ErrorBox code={error} errors={errors} />
        <div className="flex flex-col gap-xs">
          <label htmlFor={`${id}-reason`} className="font-medium">
            {reasonRequired ? labels.cancelReasonRequired : labels.cancelReason}
          </label>
          <textarea
            id={`${id}-reason`}
            name="comment"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={2000}
            aria-invalid={localError === "comment_required" || undefined}
            className={`min-h-16 w-full rounded-md border bg-surface px-md py-sm ${
              localError === "comment_required" ? "border-danger" : "border-line-strong"
            }`}
          />
        </div>
        <button
          type="submit"
          disabled={pending}
          className="flex min-h-11 items-center justify-center gap-sm rounded-md bg-danger px-lg py-sm font-medium text-brand-ink hover:bg-danger/90 disabled:opacity-60"
        >
          {pending ? labels.working : labels.confirmCancel}
        </button>
        <button
          type="button"
          onClick={() => details.current?.removeAttribute("open")}
          className="min-h-11 rounded-md px-lg py-sm font-medium text-brand hover:bg-brand-soft"
        >
          {labels.keep}
        </button>
      </form>
    </details>
  );
}
// "Issue purchase order" (finance, on a finance-approved request).
export function OrderForm({ number, version, labels, errors }) {
  const [state, formAction, pending] = useActionState(orderAction, null);
  return (
    <form action={formAction} className="flex flex-col gap-md">
      <input type="hidden" name="number" value={number} />
      <input type="hidden" name="expectedVersion" value={version} />
      <p className="text-small text-muted">{labels.help}</p>
      <ErrorBox code={state?.error} errors={errors} />
      <button
        type="submit"
        disabled={pending}
        className="flex min-h-11 items-center justify-center gap-sm rounded-md bg-brand px-lg py-sm font-medium text-brand-ink hover:bg-brand/90 disabled:opacity-60"
      >
        <Icon name="box" />
        {pending ? labels.working : labels.issue}
      </button>
    </form>
  );
}