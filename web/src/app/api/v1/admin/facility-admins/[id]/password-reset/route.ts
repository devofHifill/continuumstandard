import { serverEnv } from "@/server/env";
import { deliverNotification } from "@/server/http/notify";
import { authedRoute, json } from "@/server/http/route";
import { sendAdminPasswordReset } from "@/server/services/users";

/**
 * `POST /api/v1/admin/facility-admins/:id/password-reset` — "reset access" (B3.4).
 *
 * Unlike the public `/auth/password-reset`, this one does say when it cannot act: the caller
 * is a Super Admin looking at the account on screen, so there is no address to enumerate and
 * "resend the invite instead" is the useful answer.
 */
export const POST = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  await deliverNotification(
    "admin password reset",
    await sendAdminPasswordReset(context, id, serverEnv().SITE_BASE_URL),
  );
  return json({ ok: true });
});
