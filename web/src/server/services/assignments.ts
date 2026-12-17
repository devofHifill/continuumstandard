import "server-only";
import type { AssignResult } from "@/lib/data/service";
import { ServiceError } from "@/lib/data/service";
import { withRequestContext, type RequestContext, type Tx } from "../db/context";
import { ID_PREFIXES, newId } from "../db/ids";
import { requireAdmin } from "../http/guards";
import * as activity from "../repositories/activity";
import * as assignments from "../repositories/assignments";
import * as content from "../repositories/content";
import { managedPerson } from "./users";

/**
 * Giving training to learners (B4.3, D3).
 *
 * Two rules do the work. Learners are scoped by `managedPerson`, the same function that
 * scopes every other learner operation, so another facility's learner is 404 here too. And
 * only ACTIVE modules can be assigned: draft content is unfinished and disabled content is
 * retired, so neither should reach a learner's list by accident (scope doc §6.4).
 *
 * Assigning is idempotent. The screen lets an admin tick a module a learner already has, and
 * the honest answer to that is "nothing to do", not an error — so the result counts what was
 * created and what was skipped, and the database's unique constraint is what decides which.
 */
export async function assignTraining(
  ctx: RequestContext,
  userIds: string[],
  moduleIds: string[],
): Promise<AssignResult> {
  requireAdmin(ctx);
  // De-duplicated here so the counts mean what they say: ticking a learner twice in one
  // request is one assignment, not one created and one skipped.
  const wantedUsers = [...new Set(userIds)];
  const wantedModules = [...new Set(moduleIds)];
  if (!wantedUsers.length) throw new ServiceError("VALIDATION", "Choose at least one learner.");
  if (!wantedModules.length) throw new ServiceError("VALIDATION", "Choose at least one module.");

  return withRequestContext(ctx, async (tx) => {
    const learners = [];
    for (const id of wantedUsers) {
      learners.push(await managedPerson(tx, id, "LEARNER", "Learner"));
    }

    const deactivated = learners.filter((u) => u.status === "DEACTIVATED");
    if (deactivated.length) {
      throw new ServiceError(
        "VALIDATION",
        `${deactivated.map((u) => u.name).join(", ")} is deactivated and can't be assigned training.`,
      );
    }

    const modules = [];
    for (const id of wantedModules) {
      const mod = await content.findModule(tx, id);
      if (!mod) throw new ServiceError("NOT_FOUND", "Module not found.");
      if (mod.status !== "ACTIVE") {
        throw new ServiceError("VALIDATION", `"${mod.title}" isn't published, so it can't be assigned.`);
      }
      modules.push(mod);
    }

    const existing = await assignments.existingPairs(
      tx,
      learners.map((u) => u.id),
      modules.map((m) => m.id),
    );

    const fresh = [];
    let skipped = 0;
    for (const learner of learners) {
      for (const mod of modules) {
        if (existing.has(`${learner.id}|${mod.id}`)) {
          skipped += 1;
          continue;
        }
        fresh.push({
          id: newId(ID_PREFIXES.assignment),
          // The learner's own facility, not the caller's: a Super Admin may assign across
          // facilities, and the composite foreign key would refuse any other answer anyway.
          facilityId: learner.facilityId!,
          userId: learner.id,
          moduleId: mod.id,
          assignedById: ctx.userId,
        });
      }
    }

    const created = await assignments.insertAssignments(tx, fresh);
    // A pair the constraint rejected was assigned by somebody else a moment ago; from the
    // admin's point of view that is the same outcome as the pre-check finding it.
    skipped += fresh.length - created;

    if (created > 0) {
      const what = modules.length === 1 ? `"${modules[0].title}"` : `${modules.length} modules`;
      const whom = learners.length === 1 ? learners[0].name : `${learners.length} learners`;
      await activity.recordEvent(tx, {
        type: "MODULE_ASSIGNED",
        actorId: ctx.userId,
        // Whose feed this belongs in: one facility's if that is all it touched, otherwise the
        // platform's, because no single facility's admin should see the whole of it.
        facilityId: new Set(learners.map((u) => u.facilityId)).size === 1 ? learners[0].facilityId! : null,
        message: `${await activity.actorName(tx, ctx.userId)} assigned ${what} to ${whom}`,
      });
    }

    return { created, skipped };
  });
}

/** Shared with B4.4: may this learner open this module? */
export async function hasAssignment(tx: Tx, userId: string, moduleId: string): Promise<boolean> {
  return assignments.isAssigned(tx, userId, moduleId);
}
