import { NextResponse } from "next/server";

// Proxy (Next 16's name for middleware) runs before every matched request.
// It only does an optimistic check: "is there a session cookie at all?".
// That gives signed-out visitors a real 307 to /login. The actual check
// (cookie -> session row -> active user) happens on the server in requireUser(),
// in every page and Server Action, because a cookie can be expired or forged.
const SESSION_COOKIE = "bonacord_session"; // same name as src/server/auth/session.js

export function proxy(request) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Everything except the login page, Next internals and static files.
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|webp|ico)$).*)"],
};
