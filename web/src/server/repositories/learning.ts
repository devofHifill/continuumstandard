import "server-only";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { CheckpointOption, CheckpointResponse, DecisionCheckpoint, LearnerProgress } from "@/lib/types";
import type { Tx } from "../db/context";
import {
  answerOptions,
  assessmentAttempts,
  assessmentQuestions,
  attemptAnswers,
  checkpointOptions,
  checkpointResponses,
  decisionCheckpoints,
  knowledgeAssessments,
  learnerProgress,
  scenarioVideos,
} from "../db/schema";

/**
 * What a learner is doing inside a module (B4.4) — their decisions and where they are in the
 * video.
 *
 * These tables are facility-owned, so row-level security already limits them to the caller's
 * facility; the queries also filter by `userId`, because a learner may only ever see their own
 * record and "their facility" is not the same thing as "them".
 */

/**
 * The decision points for playback, **without the feedback**.
 *
 * The handover asked for this (§2): the mock hands the player every rationale up front, which
 * is harmless in a demo and wrong in a product — the feedback for a decision is the reward for
 * making it, and anything sent to the browser has been published whether or not the screen
 * draws it. The rationales come back from `POST /me/checkpoints/:id/response` instead.
 *
 * Note what is *not* secret here: which options exist, and their labels. The player has to
 * draw the buttons.
 */
export async function listCheckpointsForPlayback(tx: Tx, videoId: string): Promise<DecisionCheckpoint[]> {
  const cps = await tx
    .select({
      id: decisionCheckpoints.id,
      videoId: decisionCheckpoints.videoId,
      timestampSec: decisionCheckpoints.timestampSec,
      prompt: decisionCheckpoints.prompt,
      sortOrder: decisionCheckpoints.sortOrder,
      // generalRationale is deliberately absent.
    })
    .from(decisionCheckpoints)
    .where(eq(decisionCheckpoints.videoId, videoId))
    .orderBy(asc(decisionCheckpoints.timestampSec));
  if (cps.length === 0) return [];

  const opts = await tx
    .select({
      id: checkpointOptions.id,
      checkpointId: checkpointOptions.checkpointId,
      label: checkpointOptions.label,
      // rationale is deliberately absent.
    })
    .from(checkpointOptions)
    .where(inArray(checkpointOptions.checkpointId, cps.map((c) => c.id)))
    .orderBy(asc(checkpointOptions.sortOrder));

  return cps.map((c) => ({
    ...c,
    options: opts.filter((o) => o.checkpointId === c.id).map(({ id, label }) => ({ id, label })),
  }));
}

/** One decision point with its options and feedback — for answering, where feedback is due. */
export async function findCheckpointForAnswer(tx: Tx, checkpointId: string) {
  const [row] = await tx
    .select({
      id: decisionCheckpoints.id,
      videoId: decisionCheckpoints.videoId,
      generalRationale: decisionCheckpoints.generalRationale,
      moduleId: scenarioVideos.moduleId,
    })
    .from(decisionCheckpoints)
    .innerJoin(scenarioVideos, eq(scenarioVideos.id, decisionCheckpoints.videoId))
    .where(eq(decisionCheckpoints.id, checkpointId))
    .limit(1);
  if (!row) return undefined;

  const options = await tx
    .select({ id: checkpointOptions.id, label: checkpointOptions.label, rationale: checkpointOptions.rationale })
    .from(checkpointOptions)
    .where(eq(checkpointOptions.checkpointId, checkpointId))
    .orderBy(asc(checkpointOptions.sortOrder));

  return {
    ...row,
    generalRationale: row.generalRationale ?? undefined,
    options: options.map<CheckpointOption>((o) => ({
      id: o.id,
      label: o.label,
      rationale: o.rationale ?? undefined,
    })),
  };
}

function toResponse(row: typeof checkpointResponses.$inferSelect): CheckpointResponse {
  return {
    id: row.id,
    userId: row.userId,
    checkpointId: row.checkpointId,
    optionId: row.optionId,
    answeredAt: row.answeredAt.toISOString(),
  };
}

/** This learner's answers to a module's decision points. */
export async function listResponsesForModule(
  tx: Tx,
  userId: string,
  videoId: string,
): Promise<CheckpointResponse[]> {
  const rows = await tx
    .select({ response: checkpointResponses })
    .from(checkpointResponses)
    .innerJoin(decisionCheckpoints, eq(decisionCheckpoints.id, checkpointResponses.checkpointId))
    .where(and(eq(checkpointResponses.userId, userId), eq(decisionCheckpoints.videoId, videoId)))
    .orderBy(asc(decisionCheckpoints.timestampSec));
  return rows.map((r) => toResponse(r.response));
}

export async function findResponse(
  tx: Tx,
  userId: string,
  checkpointId: string,
): Promise<CheckpointResponse | undefined> {
  const [row] = await tx
    .select()
    .from(checkpointResponses)
    .where(and(eq(checkpointResponses.userId, userId), eq(checkpointResponses.checkpointId, checkpointId)))
    .limit(1);
  return row ? toResponse(row) : undefined;
}

/**
 * Record an answer, or do nothing if this learner has already answered.
 *
 * "The first answer wins" is a rule about *concurrency* as much as about honesty: two tabs, or
 * a double-tap on a slow connection, both pass any check the application could make first.
 * `checkpoint_responses_user_checkpoint_unique` is what actually decides, so the insert is
 * allowed to lose — `undefined` back means somebody else's answer got there first, and the
 * caller reads it instead.
 */
export async function insertResponseIfFirst(
  tx: Tx,
  values: { id: string; userId: string; checkpointId: string; optionId: string; facilityId: string },
): Promise<CheckpointResponse | undefined> {
  const rows = await tx
    .insert(checkpointResponses)
    .values(values)
    .onConflictDoNothing({ target: [checkpointResponses.userId, checkpointResponses.checkpointId] })
    .returning();
  return rows[0] ? toResponse(rows[0]) : undefined;
}

export async function findProgress(
  tx: Tx,
  userId: string,
  moduleId: string,
): Promise<LearnerProgress | undefined> {
  const [row] = await tx
    .select()
    .from(learnerProgress)
    .where(and(eq(learnerProgress.userId, userId), eq(learnerProgress.moduleId, moduleId)))
    .limit(1);
  if (!row) return undefined;
  return {
    userId: row.userId,
    moduleId: row.moduleId,
    status: row.status,
    lastPositionSec: row.lastPositionSec,
    furthestSec: row.furthestSec,
    videoCompleted: row.videoCompleted,
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt?.toISOString(),
  };
}

// ── Progress (B4.5) ───────────────────────────────────────

export interface ProgressValues {
  status: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
  lastPositionSec: number;
  furthestSec: number;
  videoCompleted: boolean;
  completedAt: Date | null;
}

/**
 * Write this learner's progress for this module, creating the row if it is their first save.
 *
 * The primary key is the pair (there is no surrogate id), so this is a plain upsert. The
 * caller computes the values; the database still has the final say, through three checks it
 * will not let any of this violate: positions are not negative, the resume point is never
 * ahead of the furthest point reached, and COMPLETED is exactly the state that carries a
 * `completedAt`.
 */
export async function upsertProgress(
  tx: Tx,
  key: { userId: string; moduleId: string; facilityId: string },
  values: ProgressValues,
): Promise<LearnerProgress> {
  const rows = await tx
    .insert(learnerProgress)
    .values({ ...key, ...values, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [learnerProgress.userId, learnerProgress.moduleId],
      set: { ...values, updatedAt: new Date() },
    })
    .returning();
  if (rows.length !== 1) {
    throw new Error(
      `Saving progress for ${key.userId} on ${key.moduleId} affected ${rows.length} rows; a row-level security policy is refusing it.`,
    );
  }
  const row = rows[0];
  return {
    userId: row.userId,
    moduleId: row.moduleId,
    status: row.status,
    lastPositionSec: row.lastPositionSec,
    furthestSec: row.furthestSec,
    videoCompleted: row.videoCompleted,
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt?.toISOString(),
  };
}

/**
 * Does this module have a knowledge check with questions in it?
 *
 * An assessment row with no questions does not count: a learner cannot pass what has nothing
 * to answer, so treating it as a gate would leave the module permanently incomplete.
 */
export async function hasQuestions(tx: Tx, moduleId: string): Promise<boolean> {
  const [row] = await tx
    .select({ n: sql<number>`count(${assessmentQuestions.id})` })
    .from(knowledgeAssessments)
    .innerJoin(assessmentQuestions, eq(assessmentQuestions.assessmentId, knowledgeAssessments.id))
    .where(eq(knowledgeAssessments.moduleId, moduleId));
  return Number(row?.n ?? 0) > 0;
}

/** Has this learner already passed this module's knowledge check? */
export async function hasPassedAssessment(tx: Tx, userId: string, moduleId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: assessmentAttempts.id })
    .from(assessmentAttempts)
    .innerJoin(knowledgeAssessments, eq(knowledgeAssessments.id, assessmentAttempts.assessmentId))
    .where(
      and(
        eq(assessmentAttempts.userId, userId),
        eq(knowledgeAssessments.moduleId, moduleId),
        eq(assessmentAttempts.passed, true),
      ),
    )
    .limit(1);
  return !!row;
}

// ── The knowledge check (B4.6) ────────────────────────────

export interface LearnerQuestion {
  id: string;
  text: string;
  options: { id: string; label: string }[];
}

/**
 * The knowledge check **as a learner may see it**: no `isCorrect`, no `feedback`.
 *
 * This is the one query in the codebase where a wrong column would hand over the answers. It
 * is written as an explicit projection for that reason, and `learning.test.ts` reads this
 * function's source and fails if `isCorrect` appears in it — the same guard as the playback
 * rationales, for a much higher stake.
 *
 * `content.findAssessment` returns the key and is for the editor and the scorer, which run on
 * the server. Nothing that builds a response for a learner may call it.
 */
export async function listQuestionsForLearner(tx: Tx, assessmentId: string): Promise<LearnerQuestion[]> {
  const questions = await tx
    .select({ id: assessmentQuestions.id, text: assessmentQuestions.text })
    .from(assessmentQuestions)
    .where(eq(assessmentQuestions.assessmentId, assessmentId))
    .orderBy(asc(assessmentQuestions.sortOrder));
  if (questions.length === 0) return [];

  const options = await tx
    .select({ id: answerOptions.id, questionId: answerOptions.questionId, label: answerOptions.label })
    .from(answerOptions)
    .where(inArray(answerOptions.questionId, questions.map((q) => q.id)))
    .orderBy(asc(answerOptions.sortOrder));

  return questions.map((q) => ({
    ...q,
    options: options.filter((o) => o.questionId === q.id).map(({ id, label }) => ({ id, label })),
  }));
}

/** Every attempt this learner has made at this knowledge check, oldest first. */
export async function listAttempts(tx: Tx, userId: string, assessmentId: string) {
  return tx
    .select({
      id: assessmentAttempts.id,
      scorePercent: assessmentAttempts.scorePercent,
      passed: assessmentAttempts.passed,
      submittedAt: assessmentAttempts.submittedAt,
    })
    .from(assessmentAttempts)
    .where(and(eq(assessmentAttempts.userId, userId), eq(assessmentAttempts.assessmentId, assessmentId)))
    .orderBy(asc(assessmentAttempts.submittedAt));
}

/**
 * Take the learner's progress row for this module as a lock for the rest of the transaction.
 *
 * Attempt limits are the one rule here that a second browser tab could break: two submissions
 * arriving together both count the attempts so far, both find one remaining, and both insert.
 * Unlike a decision point there is no unique constraint to lean on, because attempts are
 * *meant* to accumulate.
 *
 * So the progress row stands in for a per-learner, per-module mutex. Every learner who can
 * reach the knowledge check has one — getting there requires finishing the video, which writes
 * it — and `FOR UPDATE` makes the second transaction wait until the first has committed its
 * attempt, so it counts a true number. Returns false when there is no row, which the caller
 * treats as "has not watched the video".
 */
export async function lockProgressForUpdate(tx: Tx, userId: string, moduleId: string): Promise<boolean> {
  const rows = await tx.execute(sql`
    SELECT 1 FROM ${learnerProgress}
     WHERE ${learnerProgress.userId} = ${userId}
       AND ${learnerProgress.moduleId} = ${moduleId}
     FOR UPDATE
  `);
  return rows.rows.length > 0;
}

export interface AttemptValues {
  id: string;
  userId: string;
  assessmentId: string;
  facilityId: string;
  scorePercent: number;
  passed: boolean;
  /** questionId → chosen optionId */
  answers: Record<string, string>;
}

/** Record a graded attempt and what was chosen, in the caller's transaction. */
export async function insertAttempt(tx: Tx, values: AttemptValues) {
  const { answers, ...attempt } = values;
  const rows = await tx.insert(assessmentAttempts).values(attempt).returning();
  if (rows.length !== 1) {
    throw new Error(`Recording attempt ${values.id} affected ${rows.length} rows; a policy is refusing it.`);
  }
  const chosen = Object.entries(answers);
  if (chosen.length) {
    await tx
      .insert(attemptAnswers)
      .values(chosen.map(([questionId, optionId]) => ({ attemptId: values.id, questionId, optionId })));
  }
  return {
    id: rows[0].id,
    scorePercent: rows[0].scorePercent,
    passed: rows[0].passed,
    submittedAt: rows[0].submittedAt.toISOString(),
  };
}

/** Mark a module complete because its knowledge check has just been passed. */
export async function markCompleted(tx: Tx, userId: string, moduleId: string): Promise<void> {
  const rows = await tx
    .update(learnerProgress)
    .set({ status: "COMPLETED", completedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(learnerProgress.userId, userId),
        eq(learnerProgress.moduleId, moduleId),
        // Keep the first completion's timestamp if somehow already complete.
        ne(learnerProgress.status, "COMPLETED"),
      ),
    )
    .returning({ userId: learnerProgress.userId });
  if (rows.length > 1) {
    throw new Error(`Completing ${moduleId} for ${userId} affected ${rows.length} rows.`);
  }
}
