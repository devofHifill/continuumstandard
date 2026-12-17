import { authedRoute, json } from "@/server/http/route";
import { getMyAssessment } from "@/server/services/assessment";

/**
 * `GET /api/v1/me/training/:moduleId/assessment` — `getMyAssessment` (B4.6).
 *
 * The questions and options only. No `isCorrect`, no per-question feedback: a learner about to
 * be tested must not be able to read the answers out of the response that sets the test.
 */
export const GET = authedRoute(async (_request, { context, params }) => {
  const { moduleId } = await params;
  return json({ assessment: await getMyAssessment(context, moduleId) });
});
