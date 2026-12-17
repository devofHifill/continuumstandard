import { authedRoute, json, readJson } from "@/server/http/route";
import { checkpointsSchema, parseOrThrow } from "@/server/http/schemas";
import { saveCheckpoints } from "@/server/services/content";

/**
 * `PUT /api/v1/admin/modules/:id/checkpoints` — `saveCheckpoints` (B4.1).
 *
 * The body is the complete set, so anything absent is removed — which is why the service
 * checks what learners have answered before writing anything.
 */
export const PUT = authedRoute(async (request, { context, params }) => {
  const { id } = await params;
  const { checkpoints } = await readJson(request, (v) => parseOrThrow(checkpointsSchema, v));
  return json({ checkpoints: await saveCheckpoints(context, id, checkpoints) });
});
