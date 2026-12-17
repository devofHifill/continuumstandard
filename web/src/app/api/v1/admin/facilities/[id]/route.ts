import { authedRoute, json, readJson } from "@/server/http/route";
import { facilityInputSchema, parseOrThrow } from "@/server/http/schemas";
import { updateFacility } from "@/server/services/facilities";

/** `PATCH /api/v1/admin/facilities/:id` — `updateFacility` (B3.3). */
export const PATCH = authedRoute(async (request, { context, params }) => {
  const { id } = await params;
  const input = await readJson(request, (v) => parseOrThrow(facilityInputSchema, v));
  return json({ facility: await updateFacility(context, id, input) });
});
