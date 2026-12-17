import { authedRoute, json, readJson } from "@/server/http/route";
import { attemptSchema, parseOrThrow } from "@/server/http/schemas";
import { submitAssessment } from "@/server/services/assessment";

/**
 * `POST /api/v1/me/training/:moduleId/assessment/attempts` — `submitAssessment` (B4.6).
 *
 * The body is which option was chosen for each question, and nothing else: no score and no pass
 * flag, because both are computed here. A POST to a collection, since every attempt is a new
 * record that accumulates — which is also why the attempt limit is enforced under a row lock
 * rather than by a constraint.
 */
export const POST = authedRoute(async (request, { context, params }) => {
  const { moduleId } = await params;
  const { answers } = await readJson(request, (v) => parseOrThrow(attemptSchema, v));
  return json({ result: await submitAssessment(context, moduleId, answers) }, 201);
});
