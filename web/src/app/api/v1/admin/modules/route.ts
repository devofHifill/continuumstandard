import { authedRoute, json, readJson } from "@/server/http/route";
import { moduleDetailsSchema, parseOrThrow } from "@/server/http/schemas";
import { createModule, listModules } from "@/server/services/content";

/** `GET /api/v1/admin/modules` — `listModuleRows` (B4.1). */
export const GET = authedRoute(async (_request, { context }) => {
  return json({ modules: await listModules(context) });
});

/** `POST /api/v1/admin/modules` — `createModule`. New modules start as DRAFT. */
export const POST = authedRoute(async (request, { context }) => {
  const input = await readJson(request, (v) => parseOrThrow(moduleDetailsSchema, v));
  return json({ module: await createModule(context, input) }, 201);
});
