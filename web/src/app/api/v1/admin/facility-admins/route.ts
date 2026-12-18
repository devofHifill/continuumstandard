import { deliverNotification } from "@/server/http/notify";
import { authedRoute, json, readJson } from "@/server/http/route";
import { adminInputSchema, parseOrThrow } from "@/server/http/schemas";
import { createFacilityAdmin, listFacilityAdmins } from "@/server/services/users";
import { serverEnv } from "@/server/env";

/**
 * `/api/v1/admin/facility-admins` — `listFacilityAdmins` and `createFacilityAdmin` (B3.4).
 *
 * Several admins per facility are allowed (D11), so this is a plain list rather than one per
 * facility. A new admin is created INVITED with an emailed link; nobody sets another person's
 * password (D8).
 */
export const GET = authedRoute(async (_request, { context }) =>
  json({ admins: await listFacilityAdmins(context) }),
);

export const POST = authedRoute(async (request, { context }) => {
  const input = await readJson(request, (v) => parseOrThrow(adminInputSchema, v));
  const { user, invite } = await createFacilityAdmin(context, input, serverEnv().SITE_BASE_URL);
  await deliverNotification("admin invite", invite);
  return json({ user }, 201);
});
