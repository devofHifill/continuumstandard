import { serverEnv } from "@/server/env";
import { deliverNotification } from "@/server/http/notify";
import { authedRoute, json, readJson } from "@/server/http/route";
import { learnerInputSchema, parseOrThrow } from "@/server/http/schemas";
import { createLearner, listFacilityLearners } from "@/server/services/users";

/**
 * `/api/v1/facilities/:id/learners` — `listFacilityLearners` and `createLearner` (B3.5).
 *
 * The `:id` in the path is a *request*, not an authority. A Facility Admin naming any facility
 * but their own gets 404, which is why the id is passed to the service rather than used here:
 * `resolveFacility` reconciles it against the session, and the session wins.
 */
export const GET = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  return json({ learners: await listFacilityLearners(context, id) });
});

export const POST = authedRoute(async (request, { context, params }) => {
  const { id } = await params;
  const input = await readJson(request, (v) => parseOrThrow(learnerInputSchema, v));
  const { user, invite } = await createLearner(context, input, id, serverEnv().SITE_BASE_URL);
  await deliverNotification("learner invite", invite);
  return json({ user }, 201);
});
