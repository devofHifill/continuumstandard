import { authedRoute, json } from "@/server/http/route";
import { listAssignableModules } from "@/server/services/content";

/**
 * `GET /api/v1/modules` — `listAssignableModules` (B7.5).
 *
 * What the assignment picker offers. `/admin/modules` is the Super Admin's content list and
 * refuses a Facility Admin, so the one screen that needs a list of modules to *assign* had no
 * endpoint it was allowed to call. This one shows ACTIVE modules only, which is exactly the set
 * `assignTraining` will accept.
 */
export const GET = authedRoute(async (_request, { context }) => {
  return json({ modules: await listAssignableModules(context) });
});
