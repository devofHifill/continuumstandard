import "server-only";
import { serverEnv } from "../env";

/**
 * CSRF protection (B2.8).
 *
 * Two layers, neither of which needs a token in a form:
 *
 * 1. **`SameSite=lax` on the session cookie.** A cross-site POST does not carry it, so the
 *    request arrives unauthenticated and fails on its own. This is the real defence.
 * 2. **An Origin check**, below, for the cases SameSite does not cover: older browsers, and
 *    anything that might relax the cookie policy later. Defence in depth, cheaply.
 *
 * A classic token pair (cookie + hidden field) would add a round trip and a moving part for
 * no gain over SameSite, as long as every state-changing endpoint is POST/PATCH/DELETE — which
 * is why `GET` is exempt here, and why no GET endpoint may change anything.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isSameOrigin(request: Request): boolean {
  if (SAFE_METHODS.has(request.method)) return true;

  const origin = request.headers.get("origin");
  // No Origin header at all: not a browser form post. Server-to-server callers (and curl)
  // send none, and they do not carry the user's cookies either, so there is nothing to forge.
  if (!origin) return true;

  const allowed = new Set<string>();
  try {
    allowed.add(new URL(serverEnv().SITE_BASE_URL).origin);
  } catch {
    // SITE_BASE_URL is validated as a URL by the env schema; ignore if somehow unparseable.
  }
  // The host the request actually arrived on — covers preview URLs and localhost ports.
  const host = request.headers.get("host");
  if (host) {
    allowed.add(`https://${host}`);
    allowed.add(`http://${host}`);
  }

  return allowed.has(origin);
}
