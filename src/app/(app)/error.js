"use client";

import { useEffect, useSyncExternalStore } from "react";
import { HomeLink, StatusPage } from "@/components/status-page";
import { DICTIONARIES } from "@/i18n";

// Error boundary for every signed-in page (a Client Component, as Next.js
// requires). The message stays general: details are in the server log, never
// shown to the user. "Try again" re-renders the page with reset().
export default function AppError({ error, reset }) {
  // The page language is on <html lang>, set by the root layout.
  const locale = useSyncExternalStore(
    () => () => {},
    () => (document.documentElement.lang === "fr" ? "fr" : "en"),
    () => "en",
  );
  useEffect(() => console.error(error), [error]);
  const t = DICTIONARIES[locale].errors;
  return (
    <StatusPage icon="alert" title={t.errorTitle} text={t.errorText}>
      <button
        type="button"
        onClick={() => reset()}
        className="min-h-10 rounded-md border border-line-strong bg-surface px-lg py-sm font-medium hover:bg-neutral-soft"
      >
        {t.tryAgain}
      </button>
      <HomeLink label={t.backHome} />
    </StatusPage>
  );
}
