import "server-only";
import { securityEnv } from "../env";

/**
 * Cloudflare Turnstile verification (B6.3, decision BD13).
 *
 * Turnstile gives the browser a token; the server asks Cloudflare whether that token is good.
 * The check is worth doing because the alternative on a public form is a spam queue somebody
 * has to read through, and the enquiries that matter get lost in it.
 *
 * **Verification is skipped when no secret is configured**, and that deserves defending rather
 * than hiding. It is not the pattern used for mail, where a missing provider *refuses*. The
 * difference is what each failure costs: a refused email is an invitation nobody receives, while
 * a refused demo request is a prospective client told the form is broken. Losing a real enquiry
 * is worse than admitting some spam, especially since two other defences do not need an account
 * at all \u2014 the rate limit and the honeypot \u2014 and every lead is read by a person anyway.
 *
 * So the gap is made loud instead of fatal: `check:env` says plainly when the form is
 * unprotected, and this module logs it once per cold start rather than silently passing.
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileResult =
  | { ok: true; skipped: boolean }
  | { ok: false; reason: string };

let warned = false;

export async function verifyTurnstile(token: string | undefined, ip: string | null): Promise<TurnstileResult> {
  const secret = securityEnv().TURNSTILE_SECRET_KEY;

  if (!secret) {
    if (!warned) {
      warned = true;
      console.warn(
        "[turnstile] No TURNSTILE_SECRET_KEY: the public demo form is protected by the rate " +
          "limit and the honeypot only. Set one before launch (B6.3 / BD13).",
      );
    }
    return { ok: true, skipped: true };
  }

  // A configured secret means the check is real, so a missing token is a failure rather than
  // another thing to wave through. Anything else would make the configuration meaningless.
  if (!token) return { ok: false, reason: "no-token" };

  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);

  try {
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      // Cloudflare being slow must not hold a request open indefinitely.
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) return { ok: false, reason: `siteverify-http-${response.status}` };

    const result = (await response.json()) as { success?: boolean; "error-codes"?: string[] };
    if (result.success) return { ok: true, skipped: false };
    return { ok: false, reason: (result["error-codes"] ?? ["unknown"]).join(",") };
  } catch (error) {
    // Cloudflare unreachable. **Fail open**, loudly: an outage at a third party should not take
    // the client's contact form down with it. The rate limit and honeypot still apply, and the
    // error is logged so an outage does not pass unnoticed.
    console.error(
      `[turnstile] could not reach siteverify: ${error instanceof Error ? error.message : error}`,
    );
    return { ok: true, skipped: true };
  }
}
