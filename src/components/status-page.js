import Link from "next/link";
import { Icon } from "@/components/icon";

// A full-width message for "not found" and "something went wrong" (spec screen 10):
// an icon, a heading, one sentence and the way back. Works on the server and in the browser.
export function StatusPage({ icon, title, text, children }) {
  return (
    <main className="flex w-full flex-1 items-center justify-center px-lg py-3xl">
      <div className="flex w-full max-w-110 flex-col items-center gap-md text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-brand-soft text-brand">
          <Icon name={icon} className="size-6" />
        </span>
        <h1 className="text-heading font-semibold">{title}</h1>
        <p className="text-muted">{text}</p>
        <div className="flex flex-wrap justify-center gap-md">{children}</div>
      </div>
    </main>
  );
}

export function HomeLink({ label }) {
  return (
    <Link href="/" className="min-h-10 rounded-md bg-brand px-lg py-sm font-medium text-brand-ink hover:bg-brand/90">
      {label}
    </Link>
  );
}
