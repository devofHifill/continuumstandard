import { serverEnv } from "@/server/env";
import { deliverNotification } from "@/server/http/notify";
import { authedRoute, json, readJson } from "@/server/http/route";
import { adminUpdateSchema, parseOrThrow } from "@/server/http/schemas";
import { updateFacilityAdmin } from "@/server/services/users";

/**
 * `PATCH /api/v1/admin/facility-admins/:id` — `updateFacilityAdmin` (B3.4).
 *
 * Name, email and job title. Not the facility: moving an administrator between facilities
 * would change what they can see, so it is not a detail edit.
 */
export const PATCH = authedRoute(async (request, { context, params }) => {
  const { id } = await params;
  const input = await readJson(request, (v) => parseOrThrow(adminUpdateSchema, v));
  const { user, invite } = await updateFacilityAdmin(context, id, input, serverEnv().SITE_BASE_URL);
  // Only present when the address changed on an account that had not been claimed yet.
  await deliverNotification("admin invite", invite);
  return json({ user });
});
