"use client";

import { useActionState, useId, useState } from "react";
import { Icon } from "@/components/icon";
import { decideAction } from "@/server/requests/actions";

// Client Component: Approve in one click, Reject with a reason, from the list.
// Both post to the same decideAction Server Action as the request page
// (from=inbox brings the user back here). The server checks the turn, the
// version and the budget again, so a stale list can never approve by mistake.

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));

function Hidden({ number, version, action }) {
  return (
    <>
      <input type="hidden" name="number" value={number} />
      <input type="hidden" name="expectedVersion" value={version} />
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="from" value="inbox" />
    </>
  );
}

export function QuickActions({ number, version, labels, errors }) {
  const [approveState, approveAction, approving] = useActionState(decideAction, null);
  const [rejectState, rejectAction, rejecting] = useActionState(decideAction, null);
  const [comment, setComment] = useState("");
  const [localError, setLocalError] = useState(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const pending = approving || rejecting;
  const error = localError ?? rejectState?.error ?? approveState?.error;

  function onReject(event) {
    if (!comment.trim()) {
      event.preventDefault();
      setLocalError("comment_required");
      return;
    }
    setLocalError(null);
  }

  const showReason = open || Boolean(rejectState?.error);
  return (
    <div className="flex flex-col gap-sm">
      <div className="flex items-center gap-sm">
        <form action={approveAction} className="flex-1 md:flex-none">
          <Hidden number={number} version={version} action="APPROVE" />
          <button
            type="submit"
            disabled={pending}
            aria-label={fill(labels.approveLabel, { number })}
            className="flex min-h-11 w-full items-center justify-center gap-xs rounded-md bg-success px-md py-sm font-medium text-brand-ink hover:bg-success/90 disabled:opacity-60 md:min-h-9"
          >
            <Icon name="check" />
            {approving ? labels.working : labels.approve}
          </button>
        </form>
        <button
          type="button"
          disabled={pending}
          aria-label={fill(labels.rejectLabel, { number })}
          aria-expanded={showReason}
          onClick={() => setOpen(!showReason)}
          className="flex min-h-11 flex-1 items-center justify-center gap-xs rounded-md border border-danger bg-surface px-md py-sm font-medium text-danger hover:bg-danger-soft disabled:opacity-60 md:min-h-9 md:flex-none"
        >
          <Icon name="x" />
          {labels.reject}
        </button>
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-xs text-small text-danger">
          <Icon name="alert" className="mt-px size-4" />
          {errors[error] ?? errors.invalid}
        </p>
      )}

      {/* The reason box opens under the buttons (no browser dialog). */}
      {showReason && (
        <form action={rejectAction} onSubmit={onReject} noValidate className="flex flex-col gap-sm rounded-md border border-danger p-md">
          <Hidden number={number} version={version} action="REJECT" />
          <label htmlFor={`${id}-reason`} className="text-small font-medium">{labels.rejectReason}</label>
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
          <p className="text-small text-muted">{labels.returnHint}</p>
          <div className="flex gap-sm">
            <button
              type="submit"
              disabled={pending}
              className="flex min-h-11 flex-1 items-center justify-center rounded-md bg-danger px-md py-sm font-medium text-brand-ink hover:bg-danger/90 disabled:opacity-60 md:min-h-9"
            >
              {rejecting ? labels.working : labels.confirmReject}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setLocalError(null);
              }}
              className="min-h-11 rounded-md px-md py-sm font-medium text-brand hover:bg-brand-soft md:min-h-9"
            >
              {labels.back}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}