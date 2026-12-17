import "server-only";
import { sql, type SQL } from "drizzle-orm";

/**
 * "Is this assignment complete?" as SQL — the one definition every count uses.
 *
 * ## Why this exists
 *
 * `deriveStatus` in `lib/learning.ts` is the rule: a module is complete when the video has been
 * watched **and** the knowledge check is passed, or there is no knowledge check. Every endpoint
 * that returns rows runs that function (B4.7), so those all agree.
 *
 * Counts are the problem. A dashboard that only needs a number should not fetch every
 * assignment to count four statuses in JavaScript, so the counting happens in SQL — and the
 * moment the rule is written twice, in two languages, it can be true in one of them only.
 *
 * **B3 wrote the easy version**: `WHERE p.status = 'COMPLETED'`, the stored column. It agrees
 * with the derived rule most of the time, which is what made it survive review. It stops
 * agreeing exactly when the interesting things happen:
 *
 * - a module's questions are removed, so a learner who finished the video is now complete but
 *   the stored row still reads IN_PROGRESS (reachable — see ROADMAP Q7);
 * - questions are added to a module somebody already completed.
 *
 * The result would have been a Super Admin's facility list disagreeing with the Facility
 * Admin's own dashboard, with neither screen wrong by its own definition. Fixed here by giving
 * both one piece of SQL.
 *
 * ## The alias
 *
 * The caller's assignment table has a different alias in each query, so it is passed in and
 * interpolated with `sql.raw`. That is safe **only** because every caller passes a literal from
 * this codebase; it must never take anything derived from a request.
 */
export function assignmentIsComplete(assignmentAlias: string): SQL {
  const a = sql.raw(assignmentAlias);
  return sql`EXISTS (
    SELECT 1 FROM learner_progress p
     WHERE p.user_id = ${a}.user_id
       AND p.module_id = ${a}.module_id
       AND p.video_completed
       AND (
         NOT EXISTS (
           SELECT 1 FROM assessment_questions q
             JOIN knowledge_assessments k ON k.id = q.assessment_id
            WHERE k.module_id = ${a}.module_id
         )
         OR EXISTS (
           SELECT 1 FROM assessment_attempts t
             JOIN knowledge_assessments k2 ON k2.id = t.assessment_id
            WHERE k2.module_id = ${a}.module_id
              AND t.user_id = ${a}.user_id
              AND t.passed
         )
       )
  )`;
}
