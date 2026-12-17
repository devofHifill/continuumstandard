import "server-only";
import { attemptsRemaining, deriveStatus, nextStep } from "@/lib/learning";
import type { ActivityEvent, CheckpointResponse, DecisionCheckpoint, LearnerProgress } from "@/lib/types";
import type { AttemptSummary, LearnerReport, MyTrainingDetail, MyTrainingItem } from "@/lib/data/service";
import { ServiceError } from "@/lib/data/service";
import { withRequestContext, type RequestContext, type Tx } from "../db/context";
import { requireAdmin } from "../http/guards";
import * as activity from "../repositories/activity";
import { toModule } from "../repositories/content";
import * as learning from "../repositories/learning";
import { managedPerson } from "./users";

/**
 * The learner's own views, and the administrator reports built from the same rows (B4.7).
 *
 * ## One builder, three readers
 *
 * `MyTrainingItem` is the row behind a learner's training card. `MyTrainingDetail` is that row
 * plus their decision-point answers. `LearnerReport` is a learner plus one detail per assigned
 * module. So the admin report is not a second implementation of the learner's view — it *is*
 * the learner's view, read by someone else. Building it once is the only way the two can never
 * disagree, which matters because a report that contradicts what the learner sees on their own
 * screen is worse than no report.
 *
 * ## What changes with the reader
 *
 * Exactly one thing: rationales. A learner sees them only for decisions they have answered
 * (`listCheckpointsForReview` withholds the rest in SQL); an administrator sees all of them,
 * because they are assessing rather than learning and can already open the module in the editor.
 *
 * ## Why the status is derived and not read
 *
 * `learner_progress.status` is stored, but `deriveStatus` recomputes it from the video flag and
 * the attempts every time it is read. The stored value is the player's view of things; the
 * derived one accounts for a knowledge check passed, or questions removed from a module since.
 * The same shared function the mock used, so the two agree by construction.
 */

const attemptSummary = (a: {
  id: string;
  scorePercent: number;
  passed: boolean;
  submittedAt: Date;
}): AttemptSummary => ({
  id: a.id,
  scorePercent: a.scorePercent,
  passed: a.passed,
  submittedAt: a.submittedAt.toISOString(),
});

/** A learner with no progress row has not started: the same shape, with nothing in it. */
function emptyProgress(userId: string, moduleId: string): LearnerProgress {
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

interface Pieces {
  progress: Awaited<ReturnType<typeof learning.listProgressForUser>>;
  attempts: Awaited<ReturnType<typeof learning.listAttemptsForUser>>;
}

/** Everything about one learner that the rows are composed from, in two queries rather than per module. */
async function piecesFor(tx: Tx, userId: string): Promise<Pieces> {
  const [progress, attempts] = await Promise.all([
    learning.listProgressForUser(tx, userId),
    learning.listAttemptsForUser(tx, userId),
  ]);
  return { progress, attempts };
}

function buildItem(userId: string, row: learning.AssignedModuleRow, pieces: Pieces): MyTrainingItem {
  const moduleId = row.module.id;
  const stored = pieces.progress.find((p) => p.moduleId === moduleId);
  const progress: LearnerProgress = stored
    ? {
        userId,
        moduleId,
        status: stored.status,
        lastPositionSec: stored.lastPositionSec,
        furthestSec: stored.furthestSec,
        videoCompleted: stored.videoCompleted,
        updatedAt: stored.updatedAt.toISOString(),
        ...(stored.completedAt ? { completedAt: stored.completedAt.toISOString() } : {}),
      }
    : emptyProgress(userId, moduleId);

  // An assessment with no questions is not a knowledge check (B4.5's rule, kept consistent here).
  const hasAssessment = row.assessmentId !== null && row.questionCount > 0;
  const attempts = row.assessmentId
    ? pieces.attempts.filter((a) => a.assessmentId === row.assessmentId)
    : [];
  const status = deriveStatus(progress, hasAssessment, attempts);
  const remaining = row.assessmentId ? attemptsRemaining({ maxAttempts: row.maxAttempts }, attempts.length) : null;

  return {
    module: toModule(row.module),
    assignedAt: row.assignedAt.toISOString(),
    status,
    progress,
    videoDurationSec: row.videoDurationSec,
    checkpointCount: row.checkpointCount,
    answeredCount: row.answeredCount,
    hasAssessment,
    questionCount: row.questionCount,
    passPercent: row.passPercent,
    attempts: attempts.map(attemptSummary),
    attemptsRemaining: remaining,
    bestScorePercent: attempts.length ? Math.max(...attempts.map((a) => a.scorePercent)) : null,
    nextStep: nextStep({
      status,
      videoCompleted: progress.videoCompleted,
      hasAssessment,
      attemptsRemaining: remaining,
    }),
  };
}

async function buildDetail(
  tx: Tx,
  userId: string,
  row: learning.AssignedModuleRow,
  pieces: Pieces,
  revealRationales: boolean,
): Promise<MyTrainingDetail> {
  const item = buildItem(userId, row, pieces);
  const reviewed = await learning.listCheckpointsForReview(tx, userId, row.module.id, revealRationales);
  const decisions = reviewed.map((c) => {
    // `undefined` rather than `null`, and absent rather than empty: the view types mark these
    // optional, so a withheld rationale reads as "not sent" and not as "there isn't one".
    const checkpoint: DecisionCheckpoint = {
      id: c.id,
      videoId: c.videoId,
      timestampSec: c.timestampSec,
      prompt: c.prompt,
      sortOrder: c.sortOrder,
      options: c.options.map((o) => ({
        id: o.id,
        label: o.label,
        ...(o.rationale ? { rationale: o.rationale } : {}),
      })),
      ...(c.generalRationale ? { generalRationale: c.generalRationale } : {}),
    };
    const response: CheckpointResponse | undefined = c.response
      ? {
          id: c.response.id,
          userId: c.response.userId,
          checkpointId: c.response.checkpointId,
          optionId: c.response.optionId,
          answeredAt: c.response.answeredAt.toISOString(),
        }
      : undefined;
    return response ? { checkpoint, response } : { checkpoint };
  });
  return { ...item, decisions };
}

/**
 * Only a learner has assigned training — but *how* that is refused depends on the request.
 *
 * B4.4 answers 404 for an administrator because the module is **named in the path**, and a 403
 * there would confirm that the named module exists. A collection names nothing, so there is no
 * existence to leak and 403 is the honest answer: the caller is the wrong kind of account.
 * Using 404 everywhere would have been simpler to state and would have told a Facility Admin
 * that their own training list does not exist, which is not true.
 */
function requireLearner(ctx: RequestContext, named: boolean): void {
  if (ctx.role === "LEARNER") return;
  throw named
    ? new ServiceError("NOT_FOUND", "Module not found.")
    : new ServiceError("FORBIDDEN", "Only learners have assigned training.");
}

export async function listMyTraining(ctx: RequestContext): Promise<MyTrainingItem[]> {
  requireLearner(ctx, false);
  return withRequestContext(ctx, async (tx) => {
    const [rows, pieces] = await Promise.all([
      learning.listAssignedModules(tx, ctx.userId),
      piecesFor(tx, ctx.userId),
    ]);
    // A DISABLED module stays on the list: it was assigned, and half-finished work should not
    // vanish because the module was withdrawn from new assignments.
    //
    // The DRAFT filter, honestly, cannot fire today: B4.2 refuses to return a module to DRAFT
    // once anything is assigned to it, so an assigned module is only ever ACTIVE or DISABLED.
    // It is kept because it costs nothing and the day that rule is relaxed is the day a
    // half-edited module would otherwise appear in front of a learner — but it is a guard
    // against a future change, not something the tests can exercise now.
    return rows.filter((r) => r.module.status !== "DRAFT").map((r) => buildItem(ctx.userId, r, pieces));
  });
}

export async function getMyTraining(ctx: RequestContext, moduleId: string): Promise<MyTrainingDetail> {
  requireLearner(ctx, true);
  return withRequestContext(ctx, async (tx) => {
    const rows = await learning.listAssignedModules(tx, ctx.userId);
    const row = rows.find((r) => r.module.id === moduleId);
    if (!row) throw new ServiceError("NOT_FOUND", "Module not found.");
    const pieces = await piecesFor(tx, ctx.userId);
    return buildDetail(tx, ctx.userId, row, pieces, false);
  });
}

export async function listMyActivity(ctx: RequestContext, limit = 8): Promise<ActivityEvent[]> {
  requireLearner(ctx, false);
  return withRequestContext(ctx, (tx) => activity.listEvents(tx, { actorId: ctx.userId, limit }));
}

/**
 * One learner's full training record, for their facility's administrators.
 *
 * Two separate rules, and the first run of this endpoint was missing the first of them:
 *
 * - **`requireAdmin`** — a learner has no report screen at all. Without this a learner could
 *   read their own record through an administrator's endpoint, which happens to be harmless
 *   today and is exactly the kind of accident that stops being harmless when the shape of the
 *   report grows. The role check belongs here whether or not the data would leak.
 * - **`managedPerson`** — B3's rule about *whose* record may be read, reused rather than
 *   restated: a learner in another facility is 404, and the id in the path decides nothing.
 */
export async function getLearnerReport(ctx: RequestContext, userId: string): Promise<LearnerReport> {
  requireAdmin(ctx);
  return withRequestContext(ctx, async (tx) => {
    const learner = await managedPerson(tx, userId, "LEARNER", "Learner");
    const [rows, pieces] = await Promise.all([
      learning.listAssignedModules(tx, userId),
      piecesFor(tx, userId),
    ]);
    const items = await Promise.all(rows.map((r) => buildDetail(tx, userId, r, pieces, true)));
    return { learner, items };
  });
}
