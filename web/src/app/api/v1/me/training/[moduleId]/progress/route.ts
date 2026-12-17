import { authedRoute, json, readJson } from "@/server/http/route";
import { parseOrThrow, progressUpdateSchema } from "@/server/http/schemas";
import { saveProgress } from "@/server/services/progress";

/**
 * `PUT /api/v1/me/training/:moduleId/progress` — `saveProgress` (B4.5).
 *
 * PUT because it is idempotent: the player sends it every few seconds and sending the same
 * body twice leaves the same state. The response is what was *stored*, which may be less than
 * what was asked for — the furthest point never goes backwards and `videoCompleted` is only
 * honoured near the end of the video.
 */
export const PUT = authedRoute(async (request, { context, params }) => {
  const { moduleId } = await params;
  const update = await readJson(request, (v) => parseOrThrow(progressUpdateSchema, v));
  return json({ progress: await saveProgress(context, moduleId, update) });
});
