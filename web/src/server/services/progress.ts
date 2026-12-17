import "server-only";
import { hasWatchedToEnd } from "@/lib/learning";
import type { ProgressUpdate } from "@/lib/data/service";
import { ServiceError } from "@/lib/data/service";
import type { LearnerProgress } from "@/lib/types";
import { withRequestContext, type RequestContext } from "../db/context";
import * as activity from "../repositories/activity";
import * as content from "../repositories/content";
import * as learning from "../repositories/learning";
import { hasAssignment } from "./assignments";

/**
 * Saving where a learner has got to (B4.5).
 *
 * The player posts this every few seconds, so it has to be cheap, idempotent and
 * unsurprising. Everything interesting about it is a consequence of one position: **the
 * request body is a claim, not a record.** It arrives from a browser the learner controls, so
 * the server decides what is true and the response says what was actually stored.
 *
 * Three rules follow from that.
 *
 * 1. **The furthest point never moves backwards** (D4). It is what stops seeking past unwatched
 *    content, so if it could be lowered by a request, it would guard nothing.
 * 2. **Nothing exceeds the video's length.** A position past the end is a bug or a probe;
 *    either way the honest value is the end.
 * 3. **"I finished it" is checked, not believed.** `videoCompleted` is accepted only if the
 *    furthest point reached is actually near the end — `hasWatchedToEnd`, shared with the
 *    player so there is one definition of "the end".
 */
export async function saveProgress(
  ctx: RequestContext,
  moduleId: string,
  update: ProgressUpdate,
): Promise<LearnerProgress> {
  if (ctx.role !== "LEARNER" || !ctx.facilityId) {
    // Same reasoning as playback: a 403 on a named module would confirm it exists.
    throw new ServiceError("NOT_FOUND", "Module not found.");
  }
  const facilityId = ctx.facilityId;

  return withRequestContext(ctx, async (tx) => {
    if (!(await hasAssignment(tx, ctx.userId, moduleId))) {
      throw new ServiceError("NOT_FOUND", "Module not found.");
    }
    const [trainingModule, video] = await Promise.all([
      content.findModule(tx, moduleId),
      content.findVideo(tx, moduleId),
    ]);
    if (!trainingModule || !video) throw new ServiceError("NOT_FOUND", "Module not found.");

    const existing = await learning.findProgress(tx, ctx.userId, moduleId);
    const clamp = (n: number) => Math.min(Math.max(0, Math.round(Number.isFinite(n) ? n : 0)), video.durationSec);

    // The furthest point is at least wherever the learner now is: you cannot be at 2:00 without
    // having reached 2:00. This also keeps `lastPositionSec <= furthestSec`, which the database
    // insists on — a client that sends a position ahead of its own `furthestSec` is tidied up
    // rather than rejected.
    const lastPositionSec = clamp(update.positionSec);
    const furthestSec = Math.max(existing?.furthestSec ?? 0, clamp(update.furthestSec), lastPositionSec);

    // Sticky: once watched, always watched. A rewatch does not un-finish a module.
    const videoCompleted =
      (existing?.videoCompleted ?? false) ||
      (update.videoCompleted === true && hasWatchedToEnd(furthestSec, video.durationSec));

    const [needsAssessment, passed] = await Promise.all([
      learning.hasQuestions(tx, moduleId),
      learning.hasPassedAssessment(tx, ctx.userId, moduleId),
    ]);
    // The shared rule (`deriveStatus`): the video, plus the knowledge check if there is one.
    const complete = videoCompleted && (passed || !needsAssessment);

    const status = complete ? "COMPLETED" : "IN_PROGRESS";
    const saved = await learning.upsertProgress(
      tx,
      { userId: ctx.userId, moduleId, facilityId },
      {
        status,
        lastPositionSec,
        furthestSec,
        videoCompleted,
        // `completedAt` is kept from the first completion rather than refreshed, so the date in
        // a report is when the learner finished, not when they last opened it. The database
        // requires it to be present exactly when the status is COMPLETED.
        completedAt: complete ? (existing?.completedAt ? new Date(existing.completedAt) : new Date()) : null,
      },
    );

    // Two events, each written only on the transition, inside the same transaction as the save.
    const wasStarted = existing && existing.status !== "NOT_STARTED";
    if (!wasStarted) {
      await activity.recordEvent(tx, {
        type: "MODULE_STARTED",
        actorId: ctx.userId,
        facilityId,
        message: `${await activity.actorName(tx, ctx.userId)} started ${trainingModule.title}`,
      });
    }
    if (complete && existing?.status !== "COMPLETED") {
      // The mock records this only when a knowledge check is passed, so a module without one
      // completed in silence. Completion belongs in the feed however it was reached.
      await activity.recordEvent(tx, {
        type: "MODULE_COMPLETED",
        actorId: ctx.userId,
        facilityId,
        message: `${await activity.actorName(tx, ctx.userId)} completed ${trainingModule.title}`,
      });
    }

    return saved;
  });
}
