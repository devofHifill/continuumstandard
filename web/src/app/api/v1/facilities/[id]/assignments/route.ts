import { authedRoute, json, readJson } from "@/server/http/route";
import { assignSchema, parseOrThrow } from "@/server/http/schemas";
import { assignTraining } from "@/server/services/assignments";
import { listFacilityAssignments } from "@/server/services/reports";

/**
 * `POST /api/v1/facilities/:id/assignments` — `assignTraining` (B4.3).
 *
 * The facility in the path is not used to decide anything: each learner is scoped by the
 * caller's session, exactly as in B3, and a learner outside it is "not found". It is in the
 * URL because that is where the frontend's assignment screen lives, and because a Super Admin
 * assigning on a facility's behalf should say which facility they are looking at.
 */
export const POST = authedRoute(async (request, { context }) => {
  const { userIds, moduleIds } = await readJson(request, (v) => parseOrThrow(assignSchema, v));
  return json({ result: await assignTraining(context, userIds, moduleIds) });
});

/**
 * `GET /api/v1/facilities/:id/assignments` — `listFacilityAssignments` (B4.7).
 *
 * Every assignment in the facility with its derived status, decision-point progress, attempt
 * count and best score. The status is recomputed rather than read from `learner_progress`, so
 * this table says the same thing as the learner's own card.
 */
export const GET = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  return json({ assignments: await listFacilityAssignments(context, id) });
});
