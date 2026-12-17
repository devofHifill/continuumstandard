import { authedRoute, json } from "@/server/http/route";
import { setAdminActive } from "@/server/services/users";

/** `POST /api/v1/admin/facility-admins/:id/deactivate` — `setAdminActive` (B3.4). */
export const POST = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  return json({ user: await setAdminActive(context, id, false) });
});
