import { authedRoute, json } from "@/server/http/route";
import { listLeads } from "@/server/services/platform";

/**
 * `GET /api/v1/admin/leads` — `listLeads` (B4.8).
 *
 * Demo requests from the public website. Super Admin only, twice over: this endpoint's role
 * check, and a row-level security policy that allows no one else to read the table.
 */
export const GET = authedRoute(async (request, { context }) => {
  const asked = Number(new URL(request.url).searchParams.get("limit"));
  const limit = Number.isInteger(asked) && asked > 0 ? asked : undefined;
  return json({ leads: await listLeads(context, limit) });
});
