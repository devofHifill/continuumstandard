import { clearSessionCookie } from "@/server/auth/cookies";
import { authedRoute, json, readJson } from "@/server/http/route";
import { changePasswordSchema, parseOrThrow } from "@/server/http/schemas";
import { changePassword } from "@/server/services/auth";

/**
 * POST /api/v1/me/password — `DataService.changePassword`.
 *
 * Requires the current password, and ends **every** session afterwards, this one included.
 * The browser is therefore signed out and must sign in again with the new password — the
 * honest behaviour when the reason for changing it was "this may have been compromised".
 */
export const POST = authedRoute(async (request, { context }) => {
  const { currentPassword, newPassword } = await readJson(request, (v) =>
    parseOrThrow(changePasswordSchema, v),
  );

  await changePassword(context, currentPassword, newPassword);
  await clearSessionCookie();

  return json({ ok: true, signedOut: true });
});
