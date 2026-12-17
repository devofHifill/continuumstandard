import { authedRoute, json } from "@/server/http/route";
import { getPlayback } from "@/server/services/playback";

/**
 * `GET /api/v1/me/training/:moduleId/playback` — `getPlayback` (B4.4).
 *
 * Everything the player needs in one request: the module, its video, the decision points, the
 * learner's existing answers and where they had got to. Feedback is not included — it arrives
 * when a decision is answered.
 */
export const GET = authedRoute(async (_request, { context, params }) => {
  const { moduleId } = await params;
  return json({ playback: await getPlayback(context, moduleId) });
});
