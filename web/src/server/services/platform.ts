import "server-only";
import type { ActivityEvent, Lead } from "@/lib/types";
import type { PlatformSummary } from "@/lib/data/service";
import { withRequestContext, type RequestContext } from "../db/context";
import { requireSuperAdmin } from "../http/guards";
import * as accounts from "../repositories/accounts";
import * as activity from "../repositories/activity";
import * as platform from "../repositories/platform";

/**
 * The Super Admin's platform view (B4.8): the overview, the activity feed and the leads.
 *
 * Every function here starts with `requireSuperAdmin`, and that is the whole access story —
 * there is no facility to scope by, because these endpoints are *about* every facility.
 *
 * Note what the role check is **not** doing for the leads: row-level security already allows
 * `SELECT` on that table only to a Super Admin (migration 0001). So the check here answers a
 * clean 403 instead of an empty list, and the policy is what makes the answer true even if this
 * line were ever deleted. Two locks, as in B1.3 — the application's for the message, the
 * database's for the guarantee.
 */

export async function getPlatformSummary(ctx: RequestContext): Promise<PlatformSummary> {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, async (tx) => {
    const [counts, facilityRows, recentActivity] = await Promise.all([
      platform.countPlatform(tx),
      accounts.listFacilityRows(tx),
      activity.listEvents(tx, { limit: 10 }),
    ]);

    return {
      facilities: counts.facilities,
      learners: { active: counts.learners.active, invited: counts.learners.invited },
      admins: counts.admins,
      modules: counts.modules,
      assignments: counts.assignments,
      completionPercent: counts.assignments.total
        ? Math.round((counts.assignments.completed / counts.assignments.total) * 100)
        : 0,
      leads: counts.leads,
      facilityRows,
      recentActivity,
    };
  });
}

/**
 * The platform activity feed.
 *
 * A Super Admin sees everything, including the platform-wide events that belong to no facility
 * (`facility_id IS NULL`) — those are theirs alone, which is how the policy in migration 0001
 * already reads it.
 */
export async function listActivity(
  ctx: RequestContext,
  filter: { facilityId?: string; type?: ActivityEvent["type"]; limit?: number } = {},
): Promise<ActivityEvent[]> {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, (tx) =>
    activity.listEvents(tx, { ...filter, limit: Math.min(filter.limit ?? 50, 200) }),
  );
}

export async function listLeads(ctx: RequestContext, limit?: number): Promise<Lead[]> {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, (tx) => platform.listLeads(tx, limit));
}
