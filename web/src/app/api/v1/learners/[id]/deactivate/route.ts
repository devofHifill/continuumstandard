import { authedRoute, json } from "@/server/http/route";
import { setLearnerActive } from "@/server/services/users";

/**
 * `POST /api/v1/learners/:id/deactivate` — `setLearnerActive` (B3.5).
 *
 * Deactivating keeps every record — assignments, answers, completions — and ends the learner's
 * sessions, so they are signed out at once rather than at their next sign-in.
 */
export const POST = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  return json({ user: await setLearnerActive(context, id, false) });
});
