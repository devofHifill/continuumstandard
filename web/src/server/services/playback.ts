import "server-only";
import type { CheckpointResult, PlaybackBundle } from "@/lib/data/service";
import { ServiceError } from "@/lib/data/service";
import type { LearnerProgress } from "@/lib/types";
import { withRequestContext, type RequestContext } from "../db/context";
import { ID_PREFIXES, newId } from "../db/ids";
import * as content from "../repositories/content";
import * as learning from "../repositories/learning";
import { toPlayableVideo } from "../media/playable";
import { hasAssignment } from "./assignments";

/**
 * The scenario player (B4.4): what a learner needs to watch a module, and what happens when
 * they answer a decision point.
 *
 * ## Why almost everything here answers 404
 *
 * A learner asking for a module they were never given is told it does not exist, and so is an
 * administrator asking for playback at all. That is deliberate and it is the handover's rule
 * (§2): a 403 would confirm that the module exists, turning the player's URL into a way to
 * enumerate the platform's content. "Not found" is also simply true from where the caller
 * stands — there is no playback of that module *for them*.
 *
 * It is the one place where this codebase does not follow B3's "403 for a role that cannot
 * perform the operation at all". The difference is what the two leak: refusing an admin the
 * content list tells them nothing they did not know, while refusing playback of a *named*
 * module would confirm that name. Recorded as a deliberate exception rather than left to look
 * like drift.
 */

/**
 * The signed-in learner, or nothing that distinguishes a wrong role from a wrong id.
 *
 * Returns the facility rather than leaving the caller to assert it. A learner always has one —
 * `users_super_admin_has_no_facility` makes that a database rule — but the compiler cannot read
 * check constraints, and `ctx.facilityId!` would hide the reason behind an exclamation mark.
 */
function requireLearnerFor(ctx: RequestContext, what: string): string {
  if (ctx.role !== "LEARNER" || !ctx.facilityId) {
    throw new ServiceError("NOT_FOUND", `${what} not found.`);
  }
  return ctx.facilityId;
}

/** No row yet means not started. Nothing is written until the learner actually plays (B4.5). */
function notStarted(userId: string, moduleId: string): LearnerProgress {
  return {
    userId,
    moduleId,
    status: "NOT_STARTED",
    lastPositionSec: 0,
    furthestSec: 0,
    videoCompleted: false,
    updatedAt: new Date().toISOString(),
  };
}

export async function getPlayback(ctx: RequestContext, moduleId: string): Promise<PlaybackBundle> {
  requireLearnerFor(ctx, "Module");
  return withRequestContext(ctx, async (tx) => {
    if (!(await hasAssignment(tx, ctx.userId, moduleId))) {
      throw new ServiceError("NOT_FOUND", "Module not found.");
    }

    const [trainingModule, video] = await Promise.all([
      content.findModule(tx, moduleId),
      content.findVideo(tx, moduleId),
    ]);
    // An assigned module always has both — publishing demands them (B4.2) and a module cannot
    // return to DRAFT once assigned. If either is missing, the content has been broken by
    // hand, and "not found" is the honest answer rather than a half-built player.
    if (!trainingModule || !video) throw new ServiceError("NOT_FOUND", "Module not found.");

    const [checkpoints, responses, progress] = await Promise.all([
      learning.listCheckpointsForPlayback(tx, video.id),
      learning.listResponsesForModule(tx, ctx.userId, video.id),
      learning.findProgress(tx, ctx.userId, moduleId),
    ]);

    return {
      module: trainingModule,
      // The learner's own copy: signed now, for this sitting (B5.3).
    video: toPlayableVideo(video),
      checkpoints,
      responses,
      progress: progress ?? notStarted(ctx.userId, moduleId),
    };
  });
}

/**
 * Answer a decision point. Idempotent per (learner, checkpoint): the first answer is kept, and
 * a repeat returns that first answer with its feedback.
 *
 * There is no "right" option here — a decision point is a choice, not a question (D5), which is
 * why the result carries feedback rather than a verdict.
 */
export async function submitCheckpointResponse(
  ctx: RequestContext,
  checkpointId: string,
  optionId: string,
): Promise<CheckpointResult> {
  const facilityId = requireLearnerFor(ctx, "Decision point");
  return withRequestContext(ctx, async (tx) => {
    const checkpoint = await learning.findCheckpointForAnswer(tx, checkpointId);
    if (!checkpoint) throw new ServiceError("NOT_FOUND", "Decision point not found.");
    if (!(await hasAssignment(tx, ctx.userId, checkpoint.moduleId))) {
      throw new ServiceError("NOT_FOUND", "Decision point not found.");
    }

    // The option has to belong to *this* decision point. Without the check, a learner could
    // answer one question with another's option: the foreign key would accept it, since both
    // are real options, and the stored answer would be nonsense.
    const chosen = checkpoint.options.find((o) => o.id === optionId);
    if (!chosen) throw new ServiceError("VALIDATION", "That answer option doesn't belong to this question.");

    const inserted = await learning.insertResponseIfFirst(tx, {
      id: newId(ID_PREFIXES.checkpointResponse),
      userId: ctx.userId,
      checkpointId,
      // Row-level security needs the facility on the row; the composite foreign key makes sure
      // it is the learner's own.
      facilityId,
      optionId,
    });

    if (inserted) {
      return {
        response: inserted,
        option: chosen,
        generalRationale: checkpoint.generalRationale,
        alreadyAnswered: false,
      };
    }

    // Already answered — by an earlier request, or by another tab a moment ago. Either way the
    // first answer stands, and the feedback returned is for *that* option, not for this one.
    const existing = await learning.findResponse(tx, ctx.userId, checkpointId);
    if (!existing) {
      throw new Error(
        `The answer to ${checkpointId} was neither inserted nor found; a row-level security policy is hiding this learner's own response.`,
      );
    }
    const firstOption = checkpoint.options.find((o) => o.id === existing.optionId) ?? chosen;
    return {
      response: existing,
      option: firstOption,
      generalRationale: checkpoint.generalRationale,
      alreadyAnswered: true,
    };
  });
}
