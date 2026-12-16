import { readSessionToken, clearSessionCookie } from "@/server/auth/cookies";
import { json, route } from "@/server/http/route";
import { logout } from "@/server/services/auth";

/**
 * POST /api/v1/auth/logout — `DataService.logout`.
 *
 * Deletes the session row, so the token is dead everywhere, not merely forgotten by this
 * browser. Always succeeds: signing out of a session that has already gone is not an error.
 */
export const POST = route(async () => {
  await logout(await readSessionToken());
  await clearSessionCookie();
  return json({ ok: true });
});
