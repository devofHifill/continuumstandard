import { serverEnv } from "@/server/env";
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

  // Delivery arrives in B6.2. Until then the link is logged in development only, so the flow
  // can be walked end to end without a mail provider. Never logged in a deployed environment:
  // a reset link in a log file is a live credential.
  if (sent && serverEnv().APP_ENV === "local") {
    console.log(`[dev] password reset for ${sent.to}: ${sent.link}`);
  }

  return sameAnswer;
});
