import { setLocale } from "@/i18n/actions";
import { LOCALES } from "@/i18n";

// Server Component: each language is a submit button of a form whose action is
// a Server Action, so the toggle works even before JavaScript loads.
export function LanguageToggle({ locale, label }) {
  return (
    <form action={setLocale} aria-label={label} className="flex shrink-0 rounded-md border border-line bg-surface p-0.5">
      {LOCALES.map((code) => {
        const current = code === locale;
        return (
          <button
            key={code}
            type="submit"
            name="locale"
            value={code}
            lang={code}
            aria-pressed={current}
            className={`rounded-sm px-2.5 py-1 text-label font-medium uppercase ${
              current ? "bg-ink text-brand-ink" : "text-muted hover:text-ink"
            }`}
          >
            {code}
          </button>
        );
      })}
    </form>
  );
}
