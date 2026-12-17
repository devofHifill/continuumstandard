import { authedRoute, json } from "@/server/http/route";
import { getFacilitySummary } from "@/server/services/reports";

/**
 * `GET /api/v1/facilities/:id/summary` — `getFacilitySummary` (B4.7).
 *
 * The facility dashboard: learner counts, assignment statuses, average score, what needs
 * attention and the recent activity. Every assignment number is counted from the same rows the
 * assignments table shows, so the two cannot disagree.
 */
export const GET = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  return json({ summary: await getFacilitySummary(context, id) });
});
