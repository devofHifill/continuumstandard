import { authedRoute, json } from "@/server/http/route";
import { setFacilityActive } from "@/server/services/facilities";

/**
 * `POST /api/v1/admin/facilities/:id/deactivate` — `setFacilityActive` (B3.3).
 *
 * Two paths rather than one taking a boolean: the URL then says what happened, which matters
 * in a log and in an audit trail. Switching a facility off signs out everyone in it and blocks
 * their sign-in; nothing is deleted.
 */
export const POST = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  return json({ facility: await setFacilityActive(context, id, false) });
});
