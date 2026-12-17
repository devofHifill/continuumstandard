import { authedRoute, json } from "@/server/http/route";
import { getPlatformSummary } from "@/server/services/platform";

/**
 * `GET /api/v1/admin/summary` — `getPlatformSummary` (B4.8).
 *
 * Counts across every facility, the per-facility rows and the recent activity, in one request.
 * "Completed" here is the same SQL rule each facility's own dashboard uses, so the platform
 * figure is the sum of what the facilities themselves report.
 */
export const GET = authedRoute(async (_request, { context }) => {
  return json({ summary: await getPlatformSummary(context) });
});
