import { authedRoute, json } from "@/server/http/route";
import { getMyTraining } from "@/server/services/training";

/**
 * `GET /api/v1/me/training/:moduleId` — `getMyTraining` (B4.7).
 *
 * The list row plus the learner's own decision-point answers, for review after a scenario.
 * Rationales come back only for decisions already answered: a module can be rewatched, and an
 * unanswered decision can still be answered for the first time, so "finished the module" does
 * not make the rest of the rationales safe to send.
 */
export const GET = authedRoute(async (_request, { context, params }) => {
  const { moduleId } = await params;
  return json({ item: await getMyTraining(context, moduleId) });
});
