import { authedRoute, json, readJson } from "@/server/http/route";
import { checkpointAnswerSchema, parseOrThrow } from "@/server/http/schemas";
import { submitCheckpointResponse } from "@/server/services/playback";

/**
 * `POST /api/v1/me/checkpoints/:id/response` — `submitCheckpointResponse` (B4.4).
 *
 * Idempotent: answering twice returns the first answer, marked `alreadyAnswered`, so a retry
 * after a dropped connection is safe and a second tab cannot overwrite a decision.
 */
export const POST = authedRoute(async (request, { context, params }) => {
  const { id } = await params;
  const { optionId } = await readJson(request, (v) => parseOrThrow(checkpointAnswerSchema, v));
  return json({ result: await submitCheckpointResponse(context, id, optionId) });
});
