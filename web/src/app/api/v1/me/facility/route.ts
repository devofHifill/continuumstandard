import { authedRoute, json } from "@/server/http/route";
import { getMyFacility } from "@/server/services/users";

/**
 * `GET /api/v1/me/facility` — `getMyFacility` (B7.5).
 *
 * The sidebar names the facility on every signed-in page, for learners as much as admins, so
 * this is deliberately scoped to the caller's own rather than taking an id: `resolveFacility`
 * requires an admin, and an id-taking route would have needed a second authorisation rule just
 * to let a learner read their own facility's name.
 *
 * Answers `{ facility: null }` for a Super Admin, who belongs to no facility. That is a normal
 * answer, not an error — the sidebar shows "Platform administration" instead.
 */
export const GET = authedRoute(async (_request, { context }) => {
  return json({ facility: await getMyFacility(context) });
});
