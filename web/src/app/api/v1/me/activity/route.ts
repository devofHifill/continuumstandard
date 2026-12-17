import { authedRoute, json } from "@/server/http/route";
import { listMyActivity } from "@/server/services/training";

/**
 * `GET /api/v1/me/activity` — `listMyActivity` (B4.7).
 *
 * The learner's own events, newest first. Scoped by actor, not by facility: a learner has no
 * business reading what their colleagues did, even inside their own facility.
 */
export const GET = authedRoute(async (request, { context }) => {
  const asked = Number(new URL(request.url).searchParams.get("limit"));
  const limit = Number.isInteger(asked) && asked > 0 ? Math.min(asked, 50) : 8;
  return json({ events: await listMyActivity(context, limit) });
});
