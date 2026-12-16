import { setSessionCookie } from "@/server/auth/cookies";
import { clientIp } from "@/server/http/request";
import { json, readJson, route } from "@/server/http/route";
import { completeTokenSchema, parseOrThrow } from "@/server/http/schemas";
import { ServiceError } from "@/lib/data/service";
import { recordAttempt } from "@/server/repositories/rateLimit";
import { checkToken, completeToken } from "@/server/services/auth";

/**
 * Invite and password-reset links (B2.4).
 *
 *   GET  /api/v1/auth/tokens/:token?purpose=INVITE  — is this link usable, and whose is it?
 *   POST /api/v1/auth/tokens/:token                 — spend it: set the password and sign in
 *
 * Unknown, used, expired and wrong-purpose all give the same VALIDATION message, so the
 * endpoint cannot be used to probe for valid tokens. Rate-limited by IP for the same reason.
 */

const LIMIT_MESSAGE = "Too many attempts. Please wait a few minutes and try again.";

function purposeFrom(value: string | null): "INVITE" | "RESET" {
  if (value === "INVITE" || value === "RESET") return value;
  throw new ServiceError("VALIDATION", "Unknown link type.");
}

export const GET = route(async (request, { params }) => {
  const { token } = await params;
  const purpose = purposeFrom(new URL(request.url).searchParams.get("purpose"));

  const limit = await recordAttempt("tokenCheck", clientIp(request));
  if (!limit.allowed) throw new ServiceError("VALIDATION", LIMIT_MESSAGE);

  return json({ user: await checkToken(token, purpose) });
});

export const POST = route(async (request, { params }) => {
  const { token } = await params;
  const { purpose, password } = await readJson(request, (v) => parseOrThrow(completeTokenSchema, v));

  const limit = await recordAttempt("tokenCheck", clientIp(request));
  if (!limit.allowed) throw new ServiceError("VALIDATION", LIMIT_MESSAGE);

  const { session, token: sessionToken, expiresAt } = await completeToken(token, purpose, password);
  await setSessionCookie(sessionToken, expiresAt);

  return json({ session });
});
