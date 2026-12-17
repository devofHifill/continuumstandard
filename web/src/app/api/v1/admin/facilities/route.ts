import { authedRoute, json, readJson } from "@/server/http/route";
import { facilityInputSchema, parseOrThrow } from "@/server/http/schemas";
import { createFacility, listFacilities } from "@/server/services/facilities";

/**
 * `/api/v1/admin/facilities` — `listFacilityRows` and `createFacility` (B3.3).
 *
 * Super Admin only, enforced in the service rather than here: the route's job is to read the
 * request and write the response, and a permission check living next to the rule it protects
 * is one that cannot be forgotten when a second caller appears.
 */
export const GET = authedRoute(async (_request, { context }) =>
  json({ facilities: await listFacilities(context) }),
);

export const POST = authedRoute(async (request, { context }) => {
  const input = await readJson(request, (v) => parseOrThrow(facilityInputSchema, v));
  return json({ facility: await createFacility(context, input) }, 201);
});
