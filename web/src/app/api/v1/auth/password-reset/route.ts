import { serverEnv } from "@/server/env";
import { deliverNotification } from "@/server/http/notify";
import { clientIp } from "@/server/http/request";
import { json, readJson, route } from "@/server/http/route";
import { parseOrThrow, passwordResetRequestSchema } from "@/server/http/schemas";
import { recordAttempt } from "@/server/repositories/rateLimit";
import { requestPasswordReset } from "@/server/services/auth";

/**
 * POST /api/v1/auth/password-reset — `DataService.requestPasswordReset` (B2.5).
 *
 * **Always 200**, whatever happens: unknown address, deactivated account, even a rate-limited
 * caller. Anything else turns this into a way to test which emails have accounts.
 *
 * Being rate-limited therefore looks identical to success from the outside — the request is
 * simply not acted on. That is the intended behaviour, not an oversight.
 */
export const POST = route(async (request) => {
  const { email } = await readJson(request, (v) => parseOrThrow(passwordResetRequestSchema, v));

  const sameAnswer = json({ ok: true });

  const byEmail = await recordAttempt("passwordReset", email);
  const byIp = await recordAttempt("passwordReset", clientIp(request));
  if (!byEmail.allowed || !byIp.allowed) return sameAnswer;

  const sent = await requestPasswordReset(email, serverEnv().SITE_BASE_URL);

  // B6.2: the same template and transport as every other notification. `sent` is null when no
  // account matched, and `deliverNotification` returns quietly for null — which is what keeps
  // this endpoint's single answer single. Branching on it here would make the response time
  // depend on whether the address exists, and the whole point of `sameAnswer` is that it does
  // not. A delivery failure is logged inside, never raised, for the same reason.
  await deliverNotification("password reset", sent);

  return sameAnswer;
});
