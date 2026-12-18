import { serverEnv } from "@/server/env";
import { deliverNotification } from "@/server/http/notify";
import { authedRoute, json } from "@/server/http/route";
import { resendInvite } from "@/server/services/users";

/** `POST /api/v1/learners/:id/invite` — `resendInvite` (B3.5). The old link stops working. */
export const POST = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  await deliverNotification("learner invite", await resendInvite(context, id, serverEnv().SITE_BASE_URL));
  return json({ ok: true });
});
