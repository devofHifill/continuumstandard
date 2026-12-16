import { clearSessionCookie, readSessionToken } from "@/server/auth/cookies";
import { errorResponse, unauthenticated } from "@/server/http/errors";
import { json, route } from "@/server/http/route";
import { resolveSession } from "@/server/services/auth";

/**
 * GET /api/v1/auth/session — `DataService.getSession` / `refreshSession`.
 *
 * The UI calls this on load and when the tab regains focus. It returns 401 once the account
 * or its facility has been switched off, which is what drives the "your account was
 * deactivated" sign-out (F2.7) — and the reason sessions live in the database (BD4).
 *
 * The stale cookie is cleared on the way out, so the browser stops sending a dead token.
 */
export const GET = route(async () => {
  const session = await resolveSession(await readSessionToken());
  if (!session) {
    await clearSessionCookie();
    return errorResponse(unauthenticated());
  }
  return json({ session });
});
