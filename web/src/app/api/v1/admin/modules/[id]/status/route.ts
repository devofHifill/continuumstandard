import { authedRoute, json, readJson } from "@/server/http/route";
import { moduleStatusSchema, parseOrThrow } from "@/server/http/schemas";
import { setModuleStatus } from "@/server/services/content";

/**
 * `POST /api/v1/admin/modules/:id/status` — `setModuleStatus` (B4.2).
 *
 * One endpoint for all three states rather than `/publish` and `/disable`, because the rules
 * are about the *transition* and belong in one place: publishing demands a complete module,
 * returning to draft is refused once anyone has been assigned it, disabling is always allowed.
 */
export const POST = authedRoute(async (request, { context, params }) => {
  const { id } = await params;
  const { status } = await readJson(request, (v) => parseOrThrow(moduleStatusSchema, v));
  return json({ module: await setModuleStatus(context, id, status) });
});
