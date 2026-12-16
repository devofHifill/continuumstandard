import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { facilities, users } from "./accounts";
import {
  answerOptions,
  assessmentQuestions,
  checkpointOptions,
  decisionCheckpoints,
  knowledgeAssessments,
  trainingModules,
} from "./content";
import { progressStatusEnum } from "./enums";

/**
 * What a learner was given and what they did (B1.1) — the facility-owned tables.
 *
 * ## Why every table here carries `facility_id`
 *
 * Row-level security (BD5, migration 0001) has to answer "does this row belong to the
 * caller's facility?" on every single row. Deriving that through a join to `users` on every
 * read would be both slow and awkward inside a policy, so the facility is stored on the row.
 *
 * Denormalised data normally invites drift. Here it cannot drift, because each table declares
 * a **composite foreign key** `(user_id, facility_id) → users(id, facility_id)`. Postgres will
 * not accept a row whose facility disagrees with the user's own, and will not let a user's
 * facility change out from under existing rows. The speed of denormalisation with the
 * guarantee of normalisation.
 *
 * ## Why so many deletes are RESTRICT
 *
 * "Content a learner has answered cannot be deleted" (handover §3) is enforced here rather
 * than in application code. Deleting a module cascades down to its checkpoints and options —
 * and stops dead at the first answer pointing to one. The whole delete is refused.
 */

export const trainingAssignments = pgTable(
  "training_assignments",
  {
    id: text().primaryKey(),
    facilityId: text()
      .notNull()
      .references(() => facilities.id, { onDelete: "restrict" }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    moduleId: text()
      .notNull()
      .references(() => trainingModules.id, { onDelete: "restrict" }),
    /** Who assigned it. Kept for the audit trail, so the admin's account cannot be deleted. */
    assignedById: text()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    assignedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    /** Assigning twice is a no-op, not a duplicate row (F4.4: "already has this"). */
    unique("training_assignments_user_module_unique").on(t.userId, t.moduleId),
    index("training_assignments_facility_idx").on(t.facilityId, t.assignedAt),
    index("training_assignments_user_idx").on(t.userId),
    foreignKey({
      columns: [t.userId, t.facilityId],
      foreignColumns: [users.id, users.facilityId],
      name: "training_assignments_user_facility_fk",
    }),
  ],
);

/**
 * One row per learner per module. No surrogate id: the pair *is* the identity, which is why
 * `LearnerProgress` in `src/lib/types.ts` has no `id` field either.
 */
export const learnerProgress = pgTable(
  "learner_progress",
  {
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    moduleId: text()
      .notNull()
      .references(() => trainingModules.id, { onDelete: "restrict" }),
    facilityId: text()
      .notNull()
      .references(() => facilities.id, { onDelete: "restrict" }),
    status: progressStatusEnum().notNull().default("NOT_STARTED"),
    /** Where to resume playback. */
    lastPositionSec: integer().notNull().default(0),
    /** Furthest point reached; a learner cannot seek beyond it (D4). */
    furthestSec: integer().notNull().default(0),
    videoCompleted: boolean().notNull().default(false),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.moduleId], name: "learner_progress_pk" }),
    index("learner_progress_facility_status_idx").on(t.facilityId, t.status),
    index("learner_progress_module_idx").on(t.moduleId),
    foreignKey({
      columns: [t.userId, t.facilityId],
      foreignColumns: [users.id, users.facilityId],
      name: "learner_progress_user_facility_fk",
    }),
    check("learner_progress_positions_not_negative", sql`${t.lastPositionSec} >= 0 AND ${t.furthestSec} >= 0`),
    /** The resume point can never be ahead of the furthest point actually reached. */
    check("learner_progress_position_within_furthest", sql`${t.lastPositionSec} <= ${t.furthestSec}`),
    /** COMPLETED means completed: a timestamp, and nothing else carries one. */
    check(
      "learner_progress_completed_at_matches_status",
      sql`(${t.status} = 'COMPLETED') = (${t.completedAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * A learner's answer at a decision point. First answer wins (handover §3), which the unique
 * constraint makes true even if two tabs submit at once — the second insert simply fails.
 */
export const checkpointResponses = pgTable(
  "checkpoint_responses",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    checkpointId: text()
      .notNull()
      .references(() => decisionCheckpoints.id, { onDelete: "restrict" }),
    optionId: text()
      .notNull()
      .references(() => checkpointOptions.id, { onDelete: "restrict" }),
    facilityId: text()
      .notNull()
      .references(() => facilities.id, { onDelete: "restrict" }),
    answeredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("checkpoint_responses_user_checkpoint_unique").on(t.userId, t.checkpointId),
    index("checkpoint_responses_facility_idx").on(t.facilityId),
    index("checkpoint_responses_checkpoint_idx").on(t.checkpointId),
    foreignKey({
      columns: [t.userId, t.facilityId],
      foreignColumns: [users.id, users.facilityId],
      name: "checkpoint_responses_user_facility_fk",
    }),
  ],
);

/** Every submitted knowledge check. Attempts accumulate; the limit is per module (D6). */
export const assessmentAttempts = pgTable(
  "assessment_attempts",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    assessmentId: text()
      .notNull()
      .references(() => knowledgeAssessments.id, { onDelete: "restrict" }),
    facilityId: text()
      .notNull()
      .references(() => facilities.id, { onDelete: "restrict" }),
    /** Scored on the server, never in the browser (handover §3). */
    scorePercent: integer().notNull(),
    passed: boolean().notNull(),
    submittedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("assessment_attempts_user_assessment_idx").on(t.userId, t.assessmentId, t.submittedAt),
    index("assessment_attempts_facility_idx").on(t.facilityId),
    foreignKey({
      columns: [t.userId, t.facilityId],
      foreignColumns: [users.id, users.facilityId],
      name: "assessment_attempts_user_facility_fk",
    }),
    check("assessment_attempts_score_range", sql`${t.scorePercent} BETWEEN 0 AND 100`),
  ],
);

/**
 * What the learner chose, one row per question. The frontend type models this as a
 * `Record<questionId, optionId>`; a table gives each answer a foreign key, so the chosen
 * option must exist and cannot later be deleted out from under a graded attempt.
 */
export const attemptAnswers = pgTable(
  "attempt_answers",
  {
    attemptId: text()
      .notNull()
      .references(() => assessmentAttempts.id, { onDelete: "cascade" }),
    questionId: text()
      .notNull()
      .references(() => assessmentQuestions.id, { onDelete: "restrict" }),
    optionId: text()
      .notNull()
      .references(() => answerOptions.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.attemptId, t.questionId], name: "attempt_answers_pk" }),
    index("attempt_answers_question_idx").on(t.questionId),
  ],
);
