import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { moduleStatusEnum } from "./enums";

/**
 * Training content (B1.1): modules, their scenario video, the decision checkpoints inside
 * it, and the knowledge check.
 *
 * Content is **platform-wide** — it belongs to no facility, so these tables carry no
 * `facility_id` and get no row-level security. Who may *see* a module is decided by
 * assignments (`learning.ts`); who may *edit* one is decided by role (D12: Super Admin).
 *
 * Options and questions are real tables, not JSON columns. The frontend types nest them, but
 * a learner's answer has to point at a specific option with a foreign key — that is what
 * makes "content a learner has answered cannot be deleted" a database rule rather than a
 * hopeful check in application code (B1.2).
 */

export const trainingModules = pgTable(
  "training_modules",
  {
    id: text().primaryKey(),
    title: text().notNull(),
    description: text().notNull(),
    category: text().notNull(),
    /** A Postgres text array; order is the author's order. */
    learningObjectives: text().array().notNull().default(sql`'{}'::text[]`),
    thumbnailUrl: text().notNull(),
    estimatedMinutes: integer().notNull(),
    /** Only ACTIVE modules can be newly assigned (B4.2). */
    status: moduleStatusEnum().notNull().default("DRAFT"),
    /** Marks synthetic placeholder content that the client has not approved (D14). */
    isPlaceholder: boolean().notNull().default(true),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("training_modules_status_idx").on(t.status),
    check("training_modules_minutes_positive", sql`${t.estimatedMinutes} > 0`),
  ],
);

/** One video per module (1─1), so `moduleId` is unique rather than merely indexed. */
export const scenarioVideos = pgTable(
  "scenario_videos",
  {
    id: text().primaryKey(),
    moduleId: text()
      .notNull()
      .references(() => trainingModules.id, { onDelete: "cascade" }),
    /**
     * Where the video is, when it is **not** held by Mux: an HLS (.m3u8) or MP4 URL.
     *
     * Nullable since B5.3. A video is now playable by one of two routes — a URL we were given,
     * or a Mux playback id we sign at read time — and the check constraint below insists on at
     * least one of them, so a row can never exist that nothing can play.
     */
    sourceUrl: text(),
    /**
     * Mux's id for the stored asset (BD7). Used to ask Mux about the video — its duration
     * (B5.2), its captions (B5.4) — and to delete it. Never sent to a browser: it is the
     * handle on the asset itself, not on permission to watch it.
     */
    muxAssetId: text(),
    /**
     * Mux's id for *playing* the asset. The browser does receive this, inside a signed URL
     * that expires; on its own it plays nothing, because the asset's playback policy is
     * signed rather than public.
     */
    muxPlaybackId: text(),
    posterUrl: text(),
    /** WebVTT captions; the player shows a CC toggle when one exists (F7.3). */
    captionsUrl: text(),
    durationSec: integer().notNull(),
  },
  (t) => [
    uniqueIndex("scenario_videos_module_unique").on(t.moduleId),
    check("scenario_videos_duration_positive", sql`${t.durationSec} > 0`),
    // A video row that holds neither a URL nor a playback id is a module with an unplayable
    // scenario: the editor would save happily and a learner would meet a blank player. The
    // database refuses it instead.
    check(
      "scenario_videos_playable",
      sql`${t.sourceUrl} IS NOT NULL OR ${t.muxPlaybackId} IS NOT NULL`,
    ),
  ],
);

export const decisionCheckpoints = pgTable(
  "decision_checkpoints",
  {
    id: text().primaryKey(),
    videoId: text()
      .notNull()
      .references(() => scenarioVideos.id, { onDelete: "cascade" }),
    /** Where playback pauses. Must fall inside the video — checked against duration in B4.1. */
    timestampSec: integer().notNull(),
    prompt: text().notNull(),
    /** Feedback shown after any answer (D5). Per-option rationale lives on the option. */
    generalRationale: text(),
    sortOrder: integer().notNull(),
  },
  (t) => [
    index("decision_checkpoints_video_idx").on(t.videoId, t.timestampSec),
    check("decision_checkpoints_timestamp_not_negative", sql`${t.timestampSec} >= 0`),
  ],
);

export const checkpointOptions = pgTable(
  "checkpoint_options",
  {
    id: text().primaryKey(),
    checkpointId: text()
      .notNull()
      .references(() => decisionCheckpoints.id, { onDelete: "cascade" }),
    label: text().notNull(),
    /** Optional per-option feedback (D5). No option is "correct": grading is the quiz's job. */
    rationale: text(),
    sortOrder: integer().notNull(),
  },
  (t) => [index("checkpoint_options_checkpoint_idx").on(t.checkpointId, t.sortOrder)],
);

/** One knowledge check per module, created only when the author adds questions. */
export const knowledgeAssessments = pgTable(
  "knowledge_assessments",
  {
    id: text().primaryKey(),
    moduleId: text()
      .notNull()
      .references(() => trainingModules.id, { onDelete: "cascade" }),
    /** Pass mark in percent (D6, default 80 — client still to confirm). */
    passPercent: integer().notNull().default(80),
    /** Null means unlimited retries (D6). */
    maxAttempts: integer(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("knowledge_assessments_module_unique").on(t.moduleId),
    check(
      "knowledge_assessments_pass_percent_range",
      sql`${t.passPercent} BETWEEN 1 AND 100`,
    ),
    check(
      "knowledge_assessments_max_attempts_positive",
      sql`${t.maxAttempts} IS NULL OR ${t.maxAttempts} > 0`,
    ),
  ],
);

export const assessmentQuestions = pgTable(
  "assessment_questions",
  {
    id: text().primaryKey(),
    assessmentId: text()
      .notNull()
      .references(() => knowledgeAssessments.id, { onDelete: "cascade" }),
    text: text().notNull(),
    /** Optional explanation, shown on the results screen only after a pass (F3.6). */
    feedback: text(),
    sortOrder: integer().notNull(),
  },
  (t) => [index("assessment_questions_assessment_idx").on(t.assessmentId, t.sortOrder)],
);

/**
 * The answer key. `isCorrect` must never be sent to the browser before a learner passes
 * (handover §3) — a rule the API layer enforces by selecting columns explicitly.
 */
export const answerOptions = pgTable(
  "answer_options",
  {
    id: text().primaryKey(),
    questionId: text()
      .notNull()
      .references(() => assessmentQuestions.id, { onDelete: "cascade" }),
    label: text().notNull(),
    isCorrect: boolean().notNull().default(false),
    sortOrder: integer().notNull(),
  },
  (t) => [index("answer_options_question_idx").on(t.questionId, t.sortOrder)],
);
