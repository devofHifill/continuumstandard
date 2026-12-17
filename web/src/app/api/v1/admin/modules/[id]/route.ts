import { authedRoute, json, readJson } from "@/server/http/route";
import { moduleDetailsSchema, parseOrThrow } from "@/server/http/schemas";
import { getModuleForEdit, updateModuleDetails } from "@/server/services/content";

/** `GET /api/v1/admin/modules/:id` — `getModuleForEdit` (B4.1): the whole editor bundle. */
export const GET = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  return json({ bundle: await getModuleForEdit(context, id) });
});

/** `PATCH /api/v1/admin/modules/:id` — `updateModuleDetails`. */
export const PATCH = authedRoute(async (request, { context, params }) => {
  const { id } = await params;
  const input = await readJson(request, (v) => parseOrThrow(moduleDetailsSchema, v));
  return json({ module: await updateModuleDetails(context, id, input) });
});
