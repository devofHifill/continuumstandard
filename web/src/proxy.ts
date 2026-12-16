import { NextResponse, type NextRequest } from "next/server";

/**
 * Server-side route protection (B2.7).
 *
 * ## What this is, and what it is not
 *
 * Next.js is explicit that Proxy "should not be used as a full session management or
 * authorization solution" — it runs before every matched request and must stay fast, so it
 * cannot query Postgres. What it does here is an **optimistic check**: no session cookie at
 * all means certainly not signed in, so redirect without troubling the server.
 *
 * The authoritative check still happens where the data is: `resolveSession` reads the session
 * row, re-reads the account, and refuses a deactivated person or a switched-off facility.
 * A forged or expired cookie sails past this proxy and is rejected there. That is by design —
 * this layer exists to stop the pointless round trip, not to decide who may see what.
 *
 * ## Why it is behind a flag
 *
 * Until B7 the app's screens read from the browser's localStorage, where the server cannot see
 * a session. Enforcing here would bounce every visitor of the mock build straight to the login
 * page — including the client, in the middle of their preview. `AUTH_MODE=api` turns it on,
 * and B7 is where that happens.
 *
 * `process.env` is read directly rather than through `serverEnv()`, because the env module
 * carries a `server-only` guard that does not apply in this runtime.
 */

/** Role areas and the shared pages, from `src/lib/auth/roles.ts`. */
const PROTECTED_PREFIXES = ["/admin", "/facility", "/learn", "/profile"] as const;

const SESSION_COOKIES = ["__Host-continuum_session", "continuum_session"] as const;

export function proxy(request: NextRequest) {
  if (process.env.AUTH_MODE !== "api") return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  const needsSession = PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
  if (!needsSession) return NextResponse.next();

  const hasCookie = SESSION_COOKIES.some((name) => request.cookies.get(name)?.value);
  if (hasCookie) return NextResponse.next();

  // Send them where they were going, once they have signed in. `safeNextPath` on the login
  // page refuses anything that isn't a path inside this app, so this cannot become an open
  // redirect.
  const login = new URL("/login", request.url);
  login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  /**
   * Matched paths only. Static files, images and the API are excluded: the API returns 401 as
   * JSON rather than redirecting, which is what the frontend's error handling expects.
   */
  matcher: ["/admin/:path*", "/facility/:path*", "/learn/:path*", "/profile/:path*"],
};
