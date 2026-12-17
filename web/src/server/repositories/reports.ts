import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import {
  assessmentAttempts,
  knowledgeAssessments,
  learnerProgress,
  trainingAssignments,
  trainingModules,
  users,
} from "../db/schema";
import type { Tx } from "../db/context";

/**
 * Facility reports (B4.7): what an administrator is shown about their own facility.
 *
 * These are the first queries in the codebase that aggregate across *every* learner rather than
 * one, so they are counted in SQL rather than composed in TypeScript. The difference matters:
 * a facility with sixty learners and a dozen modules is seven hundred assignment rows, and
 * fetching all of them to count four statuses in JavaScript is a page of memory for a number.
 *
 * Every count here is also written so the database can answer it from the assignment table
 * outward. An assignment with no progress row is NOT_STARTED, which is why the status counts
 * are a LEFT JOIN with a `coalesce` rather than a count over `learner_progress`: counting the
 * progress table would quietly report a facility where nobody has begun as having nothing
 * assigned.
 */

export interface AssignmentReportRow {
  assignmentId: string;
  learner: { id: string; name: string; email: string; status: string; jobTitle: string | null };
  module: { id: string; title: string; category: string };
  assignedAt: Date;
  assignedByName: string;
  storedStatus: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
  videoCompleted: boolean;
  completedAt: Date | null;
  answeredCount: number;
  checkpointCount: number;
  questionCount: number;
  passPercent: number | null;
  maxAttempts: number | null;
  attemptsCount: number;
  passedAny: boolean;
  bestScorePercent: number | null;
}

/** Every assignment in one facility, with the per-row numbers the table shows. */
export async function listAssignmentRows(tx: Tx, facilityId: string): Promise<AssignmentReportRow[]> {
  // `assigned_by_id`, not `assigned_by`: the column keeps the `Id` suffix the schema gives it.
  // Written out by hand here, so it is worth saying that a name invented from memory is how the
  // first run of this query failed.
  const assignedBy = sql<string>`(
    SELECT b.name FROM ${users} b WHERE b.id = ${trainingAssignments}.assigned_by_id
  )`;

  const rows = await tx
    .select({
      assignmentId: trainingAssignments.id,
      learnerId: users.id,
      learnerName: users.name,
      learnerEmail: users.email,
      learnerStatus: users.status,
      learnerJobTitle: users.jobTitle,
      moduleId: trainingModules.id,
      moduleTitle: trainingModules.title,
      moduleCategory: trainingModules.category,
      assignedAt: trainingAssignments.assignedAt,
      assignedByName: assignedBy,
      storedStatus: sql<"NOT_STARTED" | "IN_PROGRESS" | "COMPLETED">`coalesce(${learnerProgress.status}, 'NOT_STARTED')`,
      videoCompleted: sql<boolean>`coalesce(${learnerProgress.videoCompleted}, false)`,
      completedAt: learnerProgress.completedAt,
      answeredCount: sql<number>`(
        SELECT count(*) FROM checkpoint_responses r
          JOIN decision_checkpoints c ON c.id = r.checkpoint_id
          JOIN scenario_videos v ON v.id = c.video_id
         WHERE v.module_id = ${trainingAssignments}.module_id
           AND r.user_id = ${trainingAssignments}.user_id
      )`,
      checkpointCount: sql<number>`(
        SELECT count(*) FROM decision_checkpoints c
          JOIN scenario_videos v ON v.id = c.video_id
         WHERE v.module_id = ${trainingAssignments}.module_id
      )`,
      questionCount: sql<number>`(
        SELECT count(*) FROM assessment_questions q
          JOIN knowledge_assessments k ON k.id = q.assessment_id
         WHERE k.module_id = ${trainingAssignments}.module_id
      )`,
      passPercent: knowledgeAssessments.passPercent,
      maxAttempts: knowledgeAssessments.maxAttempts,
      attemptsCount: sql<number>`(
        SELECT count(*) FROM ${assessmentAttempts} t
          JOIN ${knowledgeAssessments} k2 ON k2.id = t.assessment_id
         WHERE k2.module_id = ${trainingAssignments}.module_id
           AND t.user_id = ${trainingAssignments}.user_id
      )`,
      passedAny: sql<boolean>`EXISTS (
        SELECT 1 FROM ${assessmentAttempts} t
          JOIN ${knowledgeAssessments} k3 ON k3.id = t.assessment_id
         WHERE k3.module_id = ${trainingAssignments}.module_id
           AND t.user_id = ${trainingAssignments}.user_id
           AND t.passed
      )`,
      bestScorePercent: sql<number | null>`(
        SELECT max(t.score_percent) FROM ${assessmentAttempts} t
          JOIN ${knowledgeAssessments} k4 ON k4.id = t.assessment_id
         WHERE k4.module_id = ${trainingAssignments}.module_id
           AND t.user_id = ${trainingAssignments}.user_id
      )`,
    })
    .from(trainingAssignments)
    .innerJoin(users, eq(users.id, trainingAssignments.userId))
    .innerJoin(trainingModules, eq(trainingModules.id, trainingAssignments.moduleId))
    .leftJoin(
      learnerProgress,
      and(
        eq(learnerProgress.userId, trainingAssignments.userId),
        eq(learnerProgress.moduleId, trainingAssignments.moduleId),
      ),
    )
    .leftJoin(knowledgeAssessments, eq(knowledgeAssessments.moduleId, trainingAssignments.moduleId))
    .where(eq(trainingAssignments.facilityId, facilityId))
    .orderBy(desc(trainingAssignments.assignedAt), asc(users.name), asc(trainingModules.title));

  return rows.map((r) => ({
    assignmentId: r.assignmentId,
    learner: {
      id: r.learnerId,
      name: r.learnerName,
      email: r.learnerEmail,
      status: r.learnerStatus,
      jobTitle: r.learnerJobTitle,
    },
    module: { id: r.moduleId, title: r.moduleTitle, category: r.moduleCategory },
    assignedAt: r.assignedAt,
    assignedByName: r.assignedByName ?? "Someone who has since been removed",
    storedStatus: r.storedStatus,
    videoCompleted: r.videoCompleted,
    completedAt: r.completedAt,
    answeredCount: Number(r.answeredCount),
    checkpointCount: Number(r.checkpointCount),
    questionCount: Number(r.questionCount),
    passPercent: r.passPercent === null ? null : Number(r.passPercent),
    maxAttempts: r.maxAttempts === null ? null : Number(r.maxAttempts),
    attemptsCount: Number(r.attemptsCount),
    passedAny: r.passedAny,
    bestScorePercent: r.bestScorePercent === null ? null : Number(r.bestScorePercent),
  }));
}

export interface LearnerCounts {
  active: number;
  invited: number;
  deactivated: number;
}

/** How many learners of each account state the facility has. */
export async function countLearners(tx: Tx, facilityId: string): Promise<LearnerCounts> {
  const rows = await tx
    .select({ status: users.status, count: sql<number>`count(*)` })
    .from(users)
    .where(and(eq(users.facilityId, facilityId), eq(users.role, "LEARNER")))
    .groupBy(users.status);

  const counts: LearnerCounts = { active: 0, invited: 0, deactivated: 0 };
  for (const row of rows) {
    const n = Number(row.count);
    if (row.status === "ACTIVE") counts.active = n;
    else if (row.status === "INVITED") counts.invited = n;
    else if (row.status === "DEACTIVATED") counts.deactivated = n;
  }
  return counts;
}

/** Learners who were invited and have never signed in, for the attention list. */
export async function listPendingInvites(tx: Tx, facilityId: string) {
  return tx
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.facilityId, facilityId), eq(users.role, "LEARNER"), eq(users.status, "INVITED")))
    .orderBy(asc(users.name));
}
