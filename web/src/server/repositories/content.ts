import "server-only";
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { AssessmentQuestion, DecisionCheckpoint, KnowledgeAssessment, ModuleStatus, TrainingModule } from "@/lib/types";
import type { ModuleRow } from "@/lib/data/service";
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
  trainingAssignments,
  trainingModules,
} from "../db/schema";

/**
 * Training content (B4.1–B4.2): modules, their video, the decision points inside it, and the
 * knowledge check.
 *
 * Content is platform-wide, so unlike `accounts.ts` there is no facility to filter by. What
 * takes its place is a different kind of care: these tables are the only ones every facility
 * shares, so an accidental write here is visible to everybody at once. Migration 0004 makes
 * "only a Super Admin writes content" a database rule; the service layer checks it too.
 *
 * Every function takes the caller's transaction, for the same reason as everywhere else: a
 * save that rewrites checkpoints, deletes the removed ones and records the activity line is
 * one unit of work or it is a mess.
 */

// ── Mappers ───────────────────────────────────────────────

export function toModule(row: typeof trainingModules.$inferSelect): TrainingModule {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    learningObjectives: row.learningObjectives,
    thumbnailUrl: row.thumbnailUrl,
    estimatedMinutes: row.estimatedMinutes,
    status: row.status,
    isPlaceholder: row.isPlaceholder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * A video as it is **stored**, which since B5.3 is not the same as a video as it is **played**.
 *
 * `ScenarioVideo.sourceUrl` is what a browser loads, and for a Mux asset that string does not
 * exist until somebody signs a token for it — which needs a private key and a decision about
 * who is watching and for how long. Neither belongs in a repository, so this layer stops at
 * handing back the two possible addresses and lets a service resolve them (`media/playable.ts`).
 *
 * The honest shape of the thing is the point: a nullable `sourceUrl` beside a nullable playback
 * id reads as unfinished, and it *is* unfinished until the service finishes it.
 */
export interface StoredVideo {
  id: string;
  moduleId: string;
  sourceUrl: string | null;
  muxAssetId: string | null;
  muxPlaybackId: string | null;
  posterUrl?: string;
  captionsUrl?: string;
  durationSec: number;
}

function toVideo(row: typeof scenarioVideos.$inferSelect): StoredVideo {
  return {
    id: row.id,
    moduleId: row.moduleId,
    sourceUrl: row.sourceUrl,
    muxAssetId: row.muxAssetId,
    muxPlaybackId: row.muxPlaybackId,
    // `undefined`, not null: `ScenarioVideo` declares these optional and the mock omits them.
    posterUrl: row.posterUrl ?? undefined,
    captionsUrl: row.captionsUrl ?? undefined,
    durationSec: row.durationSec,
  };
}

// ── Reads ─────────────────────────────────────────────────

export async function findModule(tx: Tx, id: string): Promise<TrainingModule | undefined> {
  const [row] = await tx.select().from(trainingModules).where(eq(trainingModules.id, id)).limit(1);
  return row ? toModule(row) : undefined;
}

/**
 * The modules themselves, without `listModuleRows`' five correlated sub-selects (B7.5).
 *
 * `activeOnly` is what a Facility Admin picking training to assign sees: a DRAFT module is
 * unfinished and a DISABLED one has been withdrawn, and `assignTraining` refuses both anyway.
 * Filtering here means the picker cannot offer a choice the next call rejects.
 */
export async function listModules(
  tx: Tx,
  options: { activeOnly: boolean },
): Promise<TrainingModule[]> {
  const rows = options.activeOnly
    ? await tx.select().from(trainingModules).where(eq(trainingModules.status, "ACTIVE"))
    : await tx.select().from(trainingModules);
  return rows.map(toModule);
}

/**
 * The content list (F5). Five numbers per module, each a correlated sub-select.
 *
 * Outer columns are written `${trainingModules}.id`, not `${trainingModules.id}`: inside a
 * `sql` template a column renders **unqualified**, so the latter compiles to a bare `"id"`
 * that Postgres resolves against the subquery's own table. That mistake is silent — it is
 * valid SQL that returns a plausible zero — and it cost B3 an afternoon.
 */
export async function listModuleRows(tx: Tx): Promise<ModuleRow[]> {
  const checkpointCount = sql<number>`(
    SELECT count(*) FROM ${decisionCheckpoints} c
      JOIN ${scenarioVideos} v ON v.id = c.video_id
     WHERE v.module_id = ${trainingModules}.id
  )`;
  const questionCount = sql<number>`(
    SELECT count(*) FROM ${assessmentQuestions} q
      JOIN ${knowledgeAssessments} a ON a.id = q.assessment_id
     WHERE a.module_id = ${trainingModules}.id
  )`;
  const assignedCount = sql<number>`(
    SELECT count(*) FROM ${trainingAssignments} t WHERE t.module_id = ${trainingModules}.id
  )`;
  const completedCount = sql<number>`(
    SELECT count(*) FROM ${learnerProgress} p
     WHERE p.module_id = ${trainingModules}.id AND p.status = 'COMPLETED'
  )`;
  const hasVideo = sql<boolean>`EXISTS (
    SELECT 1 FROM ${scenarioVideos} v
     WHERE v.module_id = ${trainingModules}.id AND length(trim(v.source_url)) > 0
  )`;

  const rows = await tx
    .select({
      module: trainingModules,
      hasVideo,
      checkpointCount,
      questionCount,
      assignedCount,
      completedCount,
    })
    .from(trainingModules)
    .orderBy(desc(trainingModules.updatedAt));

  return rows.map((r) => ({
    module: toModule(r.module),
    hasVideo: r.hasVideo,
    checkpointCount: Number(r.checkpointCount),
    questionCount: Number(r.questionCount),
    assignedCount: Number(r.assignedCount),
    completedCount: Number(r.completedCount),
  }));
}

export async function findVideo(tx: Tx, moduleId: string): Promise<StoredVideo | undefined> {
  const [row] = await tx
    .select()
    .from(scenarioVideos)
    .where(eq(scenarioVideos.moduleId, moduleId))
    .limit(1);
  return row ? toVideo(row) : undefined;
}

/** Checkpoints with their options, in author order. */
export async function listCheckpoints(tx: Tx, videoId: string): Promise<DecisionCheckpoint[]> {
  const cps = await tx
    .select()
    .from(decisionCheckpoints)
    .where(eq(decisionCheckpoints.videoId, videoId))
    .orderBy(asc(decisionCheckpoints.timestampSec));
  if (cps.length === 0) return [];

  const opts = await tx
    .select()
    .from(checkpointOptions)
    .where(inArray(checkpointOptions.checkpointId, cps.map((c) => c.id)))
    .orderBy(asc(checkpointOptions.sortOrder));

  return cps.map((c) => ({
    id: c.id,
    videoId: c.videoId,
    timestampSec: c.timestampSec,
    prompt: c.prompt,
    generalRationale: c.generalRationale ?? undefined,
    sortOrder: c.sortOrder,
    options: opts
      .filter((o) => o.checkpointId === c.id)
      .map((o) => ({ id: o.id, label: o.label, rationale: o.rationale ?? undefined })),
  }));
}

/**
 * The knowledge check with its answer key.
 *
 * `isCorrect` is included here because the editor needs it. Nothing a learner can reach calls
 * this function — B4.6 builds its own reader that leaves the column out of the SELECT, which
 * is the only reliable way to keep an answer key off the wire.
 */
export async function findAssessment(tx: Tx, moduleId: string): Promise<KnowledgeAssessment | undefined> {
  const [a] = await tx
    .select()
    .from(knowledgeAssessments)
    .where(eq(knowledgeAssessments.moduleId, moduleId))
    .limit(1);
  if (!a) return undefined;

  const qs = await tx
    .select()
    .from(assessmentQuestions)
    .where(eq(assessmentQuestions.assessmentId, a.id))
    .orderBy(asc(assessmentQuestions.sortOrder));
  const opts = qs.length
    ? await tx
        .select()
        .from(answerOptions)
        .where(inArray(answerOptions.questionId, qs.map((q) => q.id)))
        .orderBy(asc(answerOptions.sortOrder))
    : [];

  const questions: AssessmentQuestion[] = qs.map((q) => ({
    id: q.id,
    text: q.text,
    feedback: q.feedback ?? undefined,
    options: opts
      .filter((o) => o.questionId === q.id)
      .map((o) => ({ id: o.id, label: o.label, isCorrect: o.isCorrect })),
  }));

  return { id: a.id, moduleId: a.moduleId, passPercent: a.passPercent, maxAttempts: a.maxAttempts, questions };
}

export async function countAssignments(tx: Tx, moduleId: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)` })
    .from(trainingAssignments)
    .where(eq(trainingAssignments.moduleId, moduleId));
  return Number(row?.n ?? 0);
}

/**
 * Which items learners have already answered — the editor locks these against removal.
 *
 * The database would refuse the delete anyway (the foreign keys are ON DELETE RESTRICT), but
 * a constraint violation arrives as an error, not as an explanation. These ids let the editor
 * grey out the delete button and the service name the item in a sentence.
 */
export async function answeredIds(tx: Tx, moduleId: string) {
  const [answeredCheckpoints, answeredChoices, answeredQuestions, answeredAnswers] = await Promise.all([
    tx
      .selectDistinct({ id: checkpointResponses.checkpointId })
      .from(checkpointResponses)
      .innerJoin(decisionCheckpoints, eq(decisionCheckpoints.id, checkpointResponses.checkpointId))
      .innerJoin(scenarioVideos, eq(scenarioVideos.id, decisionCheckpoints.videoId))
      .where(eq(scenarioVideos.moduleId, moduleId)),
    tx
      .selectDistinct({ id: checkpointResponses.optionId })
      .from(checkpointResponses)
      .innerJoin(decisionCheckpoints, eq(decisionCheckpoints.id, checkpointResponses.checkpointId))
      .innerJoin(scenarioVideos, eq(scenarioVideos.id, decisionCheckpoints.videoId))
      .where(eq(scenarioVideos.moduleId, moduleId)),
    tx
      .selectDistinct({ id: attemptAnswers.questionId })
      .from(attemptAnswers)
      .innerJoin(assessmentQuestions, eq(assessmentQuestions.id, attemptAnswers.questionId))
      .innerJoin(knowledgeAssessments, eq(knowledgeAssessments.id, assessmentQuestions.assessmentId))
      .where(eq(knowledgeAssessments.moduleId, moduleId)),
    tx
      .selectDistinct({ id: attemptAnswers.optionId })
      .from(attemptAnswers)
      .innerJoin(assessmentQuestions, eq(assessmentQuestions.id, attemptAnswers.questionId))
      .innerJoin(knowledgeAssessments, eq(knowledgeAssessments.id, assessmentQuestions.assessmentId))
      .where(eq(knowledgeAssessments.moduleId, moduleId)),
  ]);

  return {
    checkpointIds: answeredCheckpoints.map((r) => r.id),
    // One set for both kinds of option: the editor only asks "may I remove this option?".
    optionIds: [...answeredChoices.map((r) => r.id), ...answeredAnswers.map((r) => r.id)],
    questionIds: answeredQuestions.map((r) => r.id),
  };
}

// ── Writes ────────────────────────────────────────────────

/** Every write here bumps `updatedAt`, which is what the content list sorts by. */
async function touch(tx: Tx, moduleId: string) {
  await tx.update(trainingModules).set({ updatedAt: new Date() }).where(eq(trainingModules.id, moduleId));
}

function assertOneRow(rows: unknown[], what: string) {
  if (rows.length !== 1) {
    throw new Error(
      `${what} affected ${rows.length} rows; a row-level security policy is refusing it (content is Super Admin only — migration 0004).`,
    );
  }
}

export interface ModuleDetails {
  title: string;
  description: string;
  category: string;
  learningObjectives: string[];
  thumbnailUrl: string;
  estimatedMinutes: number;
}

export async function insertModule(tx: Tx, id: string, details: ModuleDetails): Promise<TrainingModule> {
  const rows = await tx
    .insert(trainingModules)
    .values({ id, ...details, status: "DRAFT", isPlaceholder: false })
    .returning();
  assertOneRow(rows, `Creating module ${id}`);
  return toModule(rows[0]);
}

export async function updateModuleRow(tx: Tx, id: string, details: ModuleDetails): Promise<TrainingModule> {
  const rows = await tx
    .update(trainingModules)
    .set({ ...details, updatedAt: new Date() })
    .where(eq(trainingModules.id, id))
    .returning();
  assertOneRow(rows, `Updating module ${id}`);
  return toModule(rows[0]);
}

export async function setModuleStatusRow(tx: Tx, id: string, status: ModuleStatus): Promise<TrainingModule> {
  const rows = await tx
    .update(trainingModules)
    .set({ status, updatedAt: new Date() })
    .where(eq(trainingModules.id, id))
    .returning();
  assertOneRow(rows, `Setting the status of module ${id}`);
  return toModule(rows[0]);
}

export interface VideoValues {
  sourceUrl: string | null;
  muxAssetId: string | null;
  muxPlaybackId: string | null;
  posterUrl: string | null;
  captionsUrl: string | null;
  durationSec: number;
}

/** One video per module, so this is an upsert on `scenario_videos_module_unique`. */
export async function upsertVideo(tx: Tx, moduleId: string, id: string, values: VideoValues): Promise<StoredVideo> {
  const rows = await tx
    .insert(scenarioVideos)
    .values({ id, moduleId, ...values })
    .onConflictDoUpdate({ target: scenarioVideos.moduleId, set: values })
    .returning();
  assertOneRow(rows, `Saving the video for module ${moduleId}`);
  await touch(tx, moduleId);
  return toVideo(rows[0]);
}

export interface CheckpointValues {
  id: string;
  timestampSec: number;
  prompt: string;
  generalRationale: string | null;
  sortOrder: number;
  options: { id: string; label: string; rationale: string | null; sortOrder: number }[];
}

/**
 * Replace a video's decision points with exactly this set.
 *
 * Removals go first, so a delete the database refuses (because a learner answered it) fails
 * before anything else is rewritten — and since the whole operation is one transaction, a
 * refusal leaves the module exactly as it was.
 */
export async function replaceCheckpoints(tx: Tx, moduleId: string, videoId: string, next: CheckpointValues[]) {
  const keptIds = next.map((c) => c.id);
  await tx
    .delete(decisionCheckpoints)
    .where(
      keptIds.length
        ? and(eq(decisionCheckpoints.videoId, videoId), notInArray(decisionCheckpoints.id, keptIds))
        : eq(decisionCheckpoints.videoId, videoId),
    );

  const existing = await tx
    .select({ id: decisionCheckpoints.id })
    .from(decisionCheckpoints)
    .where(eq(decisionCheckpoints.videoId, videoId));
  const existingIds = new Set(existing.map((r) => r.id));

  for (const c of next) {
    const { options, ...row } = c;
    if (existingIds.has(c.id)) {
      const rows = await tx
        .update(decisionCheckpoints)
        .set(row)
        .where(eq(decisionCheckpoints.id, c.id))
        .returning({ id: decisionCheckpoints.id });
      assertOneRow(rows, `Updating decision point ${c.id}`);

      const keptOptionIds = options.map((o) => o.id);
      await tx
        .delete(checkpointOptions)
        .where(
          keptOptionIds.length
            ? and(eq(checkpointOptions.checkpointId, c.id), notInArray(checkpointOptions.id, keptOptionIds))
            : eq(checkpointOptions.checkpointId, c.id),
        );
      const existingOptions = await tx
        .select({ id: checkpointOptions.id })
        .from(checkpointOptions)
        .where(eq(checkpointOptions.checkpointId, c.id));
      const existingOptionIds = new Set(existingOptions.map((r) => r.id));
      for (const o of options) {
        if (existingOptionIds.has(o.id)) {
          await tx
            .update(checkpointOptions)
            .set({ label: o.label, rationale: o.rationale, sortOrder: o.sortOrder })
            .where(eq(checkpointOptions.id, o.id));
        } else {
          await tx.insert(checkpointOptions).values({ ...o, checkpointId: c.id });
        }
      }
    } else {
      const rows = await tx
        .insert(decisionCheckpoints)
        .values({ ...row, videoId })
        .returning({ id: decisionCheckpoints.id });
      assertOneRow(rows, `Creating decision point ${c.id}`);
      if (options.length) {
        await tx.insert(checkpointOptions).values(options.map((o) => ({ ...o, checkpointId: c.id })));
      }
    }
  }

  await touch(tx, moduleId);
  return listCheckpoints(tx, videoId);
}

export interface AssessmentValues {
  id: string;
  passPercent: number;
  maxAttempts: number | null;
  questions: {
    id: string;
    text: string;
    feedback: string | null;
    sortOrder: number;
    options: { id: string; label: string; isCorrect: boolean; sortOrder: number }[];
  }[];
}

/** Replace the module's knowledge check. Same shape, and same reasoning, as the checkpoints. */
export async function replaceAssessment(tx: Tx, moduleId: string, next: AssessmentValues) {
  const inserted = await tx
    .insert(knowledgeAssessments)
    .values({ id: next.id, moduleId, passPercent: next.passPercent, maxAttempts: next.maxAttempts })
    .onConflictDoUpdate({
      target: knowledgeAssessments.moduleId,
      set: { passPercent: next.passPercent, maxAttempts: next.maxAttempts },
    })
    .returning({ id: knowledgeAssessments.id });
  assertOneRow(inserted, `Saving the knowledge check for module ${moduleId}`);
  const assessmentId = inserted[0].id;

  const keptIds = next.questions.map((q) => q.id);
  await tx
    .delete(assessmentQuestions)
    .where(
      keptIds.length
        ? and(eq(assessmentQuestions.assessmentId, assessmentId), notInArray(assessmentQuestions.id, keptIds))
        : eq(assessmentQuestions.assessmentId, assessmentId),
    );

  const existing = await tx
    .select({ id: assessmentQuestions.id })
    .from(assessmentQuestions)
    .where(eq(assessmentQuestions.assessmentId, assessmentId));
  const existingIds = new Set(existing.map((r) => r.id));

  for (const q of next.questions) {
    const { options, ...row } = q;
    if (existingIds.has(q.id)) {
      const rows = await tx
        .update(assessmentQuestions)
        .set(row)
        .where(eq(assessmentQuestions.id, q.id))
        .returning({ id: assessmentQuestions.id });
      assertOneRow(rows, `Updating question ${q.id}`);

      const keptOptionIds = options.map((o) => o.id);
      await tx
        .delete(answerOptions)
        .where(
          keptOptionIds.length
            ? and(eq(answerOptions.questionId, q.id), notInArray(answerOptions.id, keptOptionIds))
            : eq(answerOptions.questionId, q.id),
        );
      const existingOptions = await tx
        .select({ id: answerOptions.id })
        .from(answerOptions)
        .where(eq(answerOptions.questionId, q.id));
      const existingOptionIds = new Set(existingOptions.map((r) => r.id));
      for (const o of options) {
        if (existingOptionIds.has(o.id)) {
          await tx
            .update(answerOptions)
            .set({ label: o.label, isCorrect: o.isCorrect, sortOrder: o.sortOrder })
            .where(eq(answerOptions.id, o.id));
        } else {
          await tx.insert(answerOptions).values({ ...o, questionId: q.id });
        }
      }
    } else {
      const rows = await tx
        .insert(assessmentQuestions)
        .values({ ...row, assessmentId })
        .returning({ id: assessmentQuestions.id });
      assertOneRow(rows, `Creating question ${q.id}`);
      if (options.length) {
        await tx.insert(answerOptions).values(options.map((o) => ({ ...o, questionId: q.id })));
      }
    }
  }

  await touch(tx, moduleId);
  const saved = await findAssessment(tx, moduleId);
  if (!saved) throw new Error(`The knowledge check for module ${moduleId} vanished after being saved.`);
  return saved;
}

/** Has anyone ever submitted this module's knowledge check? Used by the publish rules. */
export async function countAttempts(tx: Tx, moduleId: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)` })
    .from(assessmentAttempts)
    .innerJoin(knowledgeAssessments, eq(knowledgeAssessments.id, assessmentAttempts.assessmentId))
    .where(eq(knowledgeAssessments.moduleId, moduleId));
  return Number(row?.n ?? 0);
}
