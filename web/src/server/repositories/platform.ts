import "server-only";
import { desc, sql } from "drizzle-orm";
import { facilities, leads, trainingAssignments, trainingModules, users } from "../db/schema";
import { assignmentIsComplete } from "../db/completion";
import type { Tx } from "../db/context";
import type { Lead } from "@/lib/types";

/**
 * Platform-wide numbers for the Super Admin's overview (B4.8).
 *
 * Every figure here is a `count(*)` the database answers on its own. That is the whole point of
 * a summary endpoint: the alternative is the browser fetching every facility, user, module and
 * assignment in order to call `.length` on them, which is both slower and a copy of every
 * learner's record sent to a screen that only wanted a number.
 *
 * One query per group of counts rather than one per count, grouped by the column being counted.
 */

export interface PlatformCounts {
  facilities: { active: number; inactive: number };
  learners: { active: number; invited: number; deactivated: number };
  admins: number;
  modules: { active: number; draft: number; disabled: number };
  assignments: { total: number; completed: number };
  leads: number;
}

export async function countPlatform(tx: Tx): Promise<PlatformCounts> {
  const [facilityRows, userRows, moduleRows, assignmentRow, leadRow] = await Promise.all([
    tx.select({ isActive: facilities.isActive, count: sql<number>`count(*)` }).from(facilities).groupBy(facilities.isActive),
    tx
      .select({ role: users.role, status: users.status, count: sql<number>`count(*)` })
      .from(users)
      .groupBy(users.role, users.status),
    tx
      .select({ status: trainingModules.status, count: sql<number>`count(*)` })
      .from(trainingModules)
      .groupBy(trainingModules.status),
    tx
      .select({
        total: sql<number>`count(*)`,
        // The shared rule, so this agrees with every facility's own dashboard.
        completed: sql<number>`count(*) FILTER (WHERE ${assignmentIsComplete("training_assignments")})`,
      })
      .from(trainingAssignments),
    tx.select({ count: sql<number>`count(*)` }).from(leads),
  ]);

  const counts: PlatformCounts = {
    facilities: { active: 0, inactive: 0 },
    learners: { active: 0, invited: 0, deactivated: 0 },
    admins: 0,
    modules: { active: 0, draft: 0, disabled: 0 },
    assignments: { total: Number(assignmentRow[0]?.total ?? 0), completed: Number(assignmentRow[0]?.completed ?? 0) },
    leads: Number(leadRow[0]?.count ?? 0),
  };

  for (const r of facilityRows) {
    if (r.isActive) counts.facilities.active = Number(r.count);
    else counts.facilities.inactive = Number(r.count);
  }
  for (const r of userRows) {
    const n = Number(r.count);
    if (r.role === "LEARNER") {
      if (r.status === "ACTIVE") counts.learners.active += n;
      else if (r.status === "INVITED") counts.learners.invited += n;
      else if (r.status === "DEACTIVATED") counts.learners.deactivated += n;
    } else if (r.role === "FACILITY_ADMIN" && r.status !== "DEACTIVATED") {
      // Deactivated admins are not "admins you have"; the Super Admin manages them elsewhere.
      counts.admins += n;
    }
  }
  for (const r of moduleRows) {
    const n = Number(r.count);
    if (r.status === "ACTIVE") counts.modules.active = n;
    else if (r.status === "DRAFT") counts.modules.draft = n;
    else if (r.status === "DISABLED") counts.modules.disabled = n;
  }
  return counts;
}

/**
 * Demo requests from the public website, newest first.
 *
 * The only table a stranger can cause a row in, and the only one holding personal data with no
 * facility to scope it to. Row-level security already restricts `SELECT` to a Super Admin
 * (migration 0001), so the service's role check is the second lock rather than the only one.
 */
export async function listLeads(tx: Tx, limit = 200): Promise<Lead[]> {
  const rows = await tx
    .select()
    .from(leads)
    .orderBy(desc(leads.createdAt), desc(leads.id))
    .limit(Math.min(limit, 500));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    organization: r.organization,
    ...(r.role ? { role: r.role } : {}),
    ...(r.phone ? { phone: r.phone } : {}),
    ...(r.facilities ? { facilities: r.facilities } : {}),
    ...(r.message ? { message: r.message } : {}),
    ...(r.source ? { source: r.source } : {}),
    createdAt: r.createdAt.toISOString(),
  }));
}
