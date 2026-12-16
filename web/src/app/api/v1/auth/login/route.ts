import { ServiceError } from "@/lib/data/service";
import { setSessionCookie } from "@/server/auth/cookies";
import { json, readJson, route } from "@/server/http/route";
import { loginSchema, parseOrThrow } from "@/server/http/schemas";
import { clientIp } from "@/server/http/request";
import { clearAttempts, recordAttempt } from "@/server/repositories/rateLimit";
import { login } from "@/server/services/auth";

/**
 * POST /api/v1/auth/login — `DataService.login` (handover §2).
 *
 * Rate-limited twice: by email, so one account cannot be ground through a password list, and
 * by IP, so one host cannot work through a list of accounts (B2.6). Both report the same
 * message as a failed sign-in, because saying "too many attempts for this email" would itself
 * confirm the address exists.
 */
export const POST = route(async (request) => {
  const { email, password } = await readJson(request, (v) => parseOrThrow(loginSchema, v));

  const byEmail = await recordAttempt("login", email);
  const byIp = await recordAttempt("loginByIp", clientIp(request));
  if (!byEmail.allowed || !byIp.allowed) {
    throw new ServiceError(
      "UNAUTHENTICATED",
      "Too many sign-in attempts. Please wait a few minutes and try again.",
    );
  }

  const { session, token, expiresAt } = await login(email, password);

  // A success clears the counter, so someone who mistyped twice is not left near the limit.
  await clearAttempts("login", email);
  await setSessionCookie(token, expiresAt);

  return json({ session });
});
