import { serverEnv } from "@/server/env";
import { deliverNotification } from "@/server/http/notify";
import { authedRoute, json } from "@/server/http/route";
import { resendAdminInvite } from "@/server/services/users";

/**
 * `POST /api/v1/admin/facility-admins/:id/invite` — `resendAdminInvite` (B3.4).
 *
 * The previous link stops working. Refused with a VALIDATION message if the account has
 * already been set up — there is nothing to invite them to.
 */
export const POST = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  await deliverNotification(
    "admin invite",
    await resendAdminInvite(context, id, serverEnv().SITE_BASE_URL),
  );
  return json({ ok: true });
});
