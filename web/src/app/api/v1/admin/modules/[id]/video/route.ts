import { authedRoute, json, readJson } from "@/server/http/route";
import { parseOrThrow, videoSchema } from "@/server/http/schemas";
import { saveModuleVideo } from "@/server/services/content";

/**
 * `PUT /api/v1/admin/modules/:id/video` — `saveModuleVideo` (B4.1).
 *
 * PUT, not POST: a module has at most one video, so this replaces it. Sending the same body
 * twice leaves the same single row.
 */
export const PUT = authedRoute(async (request, { context, params }) => {
  const { id } = await params;
  const input = await readJson(request, (v) => parseOrThrow(videoSchema, v));
  return json({ video: await saveModuleVideo(context, id, input) });
});
