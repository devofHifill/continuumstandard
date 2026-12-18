import { serverEnv } from "@/server/env";
import { deliverNotification } from "@/server/http/notify";
import { authedRoute, json, readJson } from "@/server/http/route";
import { learnerInputSchema, parseOrThrow } from "@/server/http/schemas";
import { updateLearner } from "@/server/services/users";

/**
 * `PATCH /api/v1/learners/:id` — `updateLearner` (B3.5).
 *
 * No facility in the path: the learner's own facility decides, and a learner in another one is
 * "not found". Admins manage learner email addresses; learners cannot change their own.
 */
export const PATCH = authedRoute(async (request, { context, params }) => {
  const { id } = await params;
  const input = await readJson(request, (v) => parseOrThrow(learnerInputSchema, v));
  const { user, invite } = await updateLearner(context, id, input, serverEnv().SITE_BASE_URL);
  await deliverNotification("learner invite", invite);
  return json({ user });
});
