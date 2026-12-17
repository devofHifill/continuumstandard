import { authedRoute, json, readJson } from "@/server/http/route";
import { assessmentSchema, parseOrThrow } from "@/server/http/schemas";
import { saveAssessment } from "@/server/services/content";

/** `PUT /api/v1/admin/modules/:id/assessment` — `saveAssessment` (B4.1). Replaces the lot. */
export const PUT = authedRoute(async (request, { context, params }) => {
  const { id } = await params;
  const input = await readJson(request, (v) => parseOrThrow(assessmentSchema, v));
  return json({ assessment: await saveAssessment(context, id, input) });
});
