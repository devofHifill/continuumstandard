import { authedRoute, json } from "@/server/http/route";
import { activityFilterSchema, parseOrThrow } from "@/server/http/schemas";
import { listActivity } from "@/server/services/platform";

/**
 * `GET /api/v1/admin/activity` — `listActivity` (B4.8).
 *
 * The whole platform's feed, optionally narrowed by facility or event type. The query string is
 * validated like any other input: a `type` that is not one of the known events is a 422 rather
 * than a filter that silently matches nothing.
 */
export const GET = authedRoute(async (request, { context }) => {
  const query = new URL(request.url).searchParams;
  const filter = parseOrThrow(activityFilterSchema, {
    facilityId: query.get("facilityId") ?? undefined,
    type: query.get("type") ?? undefined,
    limit: query.get("limit") ?? undefined,
  });
  return json({ events: await listActivity(context, filter) });
});
