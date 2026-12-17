import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db/context";
import { trainingAssignments } from "../db/schema";

/**
 * Who has been given what (B4.3).
 *
 * `training_assignments` is facility-owned, so row-level security applies and these queries
 * see only the caller's facility — a Facility Admin cannot discover another facility's
 * assignments even by asking for a specific pair.
 */

/** Which of these learner/module pairs already exist, as `userId|moduleId` keys. */
export async function existingPairs(tx: Tx, userIds: string[], moduleIds: string[]): Promise<Set<string>> {
  if (!userIds.length || !moduleIds.length) return new Set();
  const rows = await tx
    .select({ userId: trainingAssignments.userId, moduleId: trainingAssignments.moduleId })
    .from(trainingAssignments)
    .where(
      and(
        inArray(trainingAssignments.userId, userIds),
        inArray(trainingAssignments.moduleId, moduleIds),
      ),
    );
  return new Set(rows.map((r) => `${r.userId}|${r.moduleId}`));
}

export interface AssignmentValues {
  id: string;
  facilityId: string;
  userId: string;
  moduleId: string;
  assignedById: string;
}

/**
 * Insert the new assignments, ignoring any that already exist.
 *
 * `onConflictDoNothing` on `training_assignments_user_module_unique` is the guarantee, not the
 * caller's pre-check: two admins assigning the same module at the same moment both pass the
 * check, and only the constraint decides. The row count returned is therefore the number
 * actually created, which is what the screen reports.
 */
export async function insertAssignments(tx: Tx, values: AssignmentValues[]): Promise<number> {
  if (!values.length) return 0;
  const rows = await tx
    .insert(trainingAssignments)
    .values(values)
    .onConflictDoNothing({ target: [trainingAssignments.userId, trainingAssignments.moduleId] })
    .returning({ id: trainingAssignments.id });
  return rows.length;
}

/** Does this learner have this module? Used by B4.4's playback guard. */
export async function isAssigned(tx: Tx, userId: string, moduleId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: trainingAssignments.id })
    .from(trainingAssignments)
    .where(and(eq(trainingAssignments.userId, userId), eq(trainingAssignments.moduleId, moduleId)))
    .limit(1);
  return !!row;
}
