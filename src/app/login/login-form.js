"use client";

import { useActionState, useState } from "react";
import { login } from "@/server/auth/actions";
import { Icon } from "@/components/icon";

// Client Component: useActionState keeps the Server Action's result (an error
// code) and its pending state, so the form can show errors without a reload.
// It still posts as a normal form if JavaScript has not loaded yet.
export function LoginForm({ labels, demoPasswordHint }) {
  const [state, formAction, pending] = useActionState(login, null);
  // React resets a form after its action finishes. The email is controlled so it
  // survives a failed attempt; the password is cleared on purpose.
  const [email, setEmail] = useState("");
  const error = state?.error ? labels.errors[state.error] : null;

  return (
    <form action={formAction} noValidate className="flex w-full flex-col gap-lg">
      <div className="flex flex-col gap-xs">
        <label htmlFor="email" className="text-body font-medium">
          {labels.email}
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="karim.benali@orya.example"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "login-error" : undefined}
          className="rounded-md border border-line-strong bg-surface px-md py-sm placeholder:text-muted"
        />
      </div>
      <div className="flex flex-col gap-xs">
        <label htmlFor="password" className="text-body font-medium">
          {labels.password}
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={[error && "login-error", demoPasswordHint && "password-hint"].filter(Boolean).join(" ") || undefined}
          className="rounded-md border border-line-strong bg-surface px-md py-sm"
        />
        {demoPasswordHint && (
          <p id="password-hint" className="text-small text-muted">
            {demoPasswordHint}
          </p>
        )}
      </div>

      {error && (
        <p id="login-error" role="alert" className="flex items-start gap-sm rounded-md bg-danger-soft p-md text-small text-danger">
          <Icon name="alert" className="mt-px size-4" />
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="flex min-h-11 w-full items-center justify-center gap-sm rounded-md bg-brand px-lg py-sm font-medium text-brand-ink hover:bg-brand/90 disabled:opacity-70"
      >
        <Icon name="lock" />
        {pending ? labels.submitting : labels.submit}
      </button>
    </form>
  );
}
