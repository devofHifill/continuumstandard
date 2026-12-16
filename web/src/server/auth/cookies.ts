import "server-only";
import { cookies } from "next/headers";
import { SESSION_LIFETIME_MS } from "./tokens";

/**
 * The session cookie (B2.3, BD4).
 *
 * Four attributes, each doing a job:
 * - **httpOnly** — JavaScript cannot read it, so an XSS flaw cannot steal the session.
 * - **secure** — never sent over plain HTTP. Off on localhost, which has no certificate.
 * - **sameSite: lax** — not sent on cross-site POSTs, which is most of CSRF defence (B2.8).
 *   "lax" rather than "strict" so that following a link from an email arrives signed in.
 * - **path: /** — the whole app, including the API.
 *
 * `__Host-` prefix: browsers refuse such a cookie unless it is Secure, path=/ and has no
 * Domain, which stops a subdomain from writing a session cookie for the parent domain. Only
 * usable over HTTPS, so local development falls back to the plain name.
 */

const PRODUCTION_NAME = "__Host-continuum_session";
const LOCAL_NAME = "continuum_session";

/** Named so it cannot be mistaken for a React Hook — `useX` trips the rules-of-hooks lint. */
function cookiesAreSecure(): boolean {
  return process.env.NODE_ENV === "production";
}

export function sessionCookieName(): string {
  return cookiesAreSecure() ? PRODUCTION_NAME : LOCAL_NAME;
}

/** Both names, so a cookie set before an environment changed is still found. */
export function sessionCookieNames(): readonly string[] {
  return [PRODUCTION_NAME, LOCAL_NAME];
}

export async function readSessionToken(): Promise<string | null> {
  const jar = await cookies();
  for (const name of sessionCookieNames()) {
    const value = jar.get(name)?.value;
    if (value) return value;
  }
  return null;
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const jar = await cookies();
  jar.set(sessionCookieName(), token, {
    httpOnly: true,
    secure: cookiesAreSecure(),
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    maxAge: Math.floor(SESSION_LIFETIME_MS / 1000),
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  // Clear both names: an old cookie left behind would be sent on every request.
  for (const name of sessionCookieNames()) {
    jar.set(name, "", { httpOnly: true, secure: cookiesAreSecure(), sameSite: "lax", path: "/", maxAge: 0 });
  }
}
