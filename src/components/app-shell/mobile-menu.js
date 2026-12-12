"use client";

import { useRef } from "react";
import { Icon } from "@/components/icon";

// The phone menu: a native <dialog> opened as a modal. The browser then traps
// focus inside it, closes it with Escape and makes the page behind inert.
// Its content (navigation, language, sign out) is rendered on the server and
// passed in as children.
export function MobileMenu({ openLabel, closeLabel, title, children }) {
  const dialog = useRef(null);
  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        aria-label={openLabel}
        aria-haspopup="dialog"
        className="-ml-sm flex size-11 items-center justify-center rounded-md text-ink"
      >
        <Icon name="menu" className="size-5" />
      </button>
      <dialog
        ref={dialog}
        aria-label={title}
        // a click on a link inside closes the menu before the page changes
        onClick={(event) => {
          if (event.target === dialog.current || event.target.closest("a")) dialog.current.close();
        }}
        className="m-0 h-dvh max-h-none w-[280px] max-w-[85vw] bg-surface p-0 text-ink backdrop:bg-ink/40"
      >
        <div className="flex h-full flex-col">
          <div className="flex justify-end p-sm">
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label={closeLabel}
              className="flex size-11 items-center justify-center rounded-md"
            >
              <Icon name="x" className="size-5" />
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}