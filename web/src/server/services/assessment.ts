import "server-only";
import { attemptsRemaining, scoreAttempt } from "@/lib/learning";
import type { AssessmentResult, LearnerAssessment } from "@/lib/data/service";
import { ServiceError } from "@/lib/data/service";
import type { KnowledgeAssessment } from "@/lib/types";
import { withRequestContext, type RequestContext, type Tx } from "../db/context";
import { ID_PREFIXES, newId } from "../db/ids";
import * as activity from "../repositories/activity";
import * as content from "../repositories/content";
import * as learning from "../repositories/learning";
import { hasAssignment } from "./assignments";

/**
 * The knowledge check (B4.6) — the part of this API with something genuinely worth protecting.
 *
 * ## Two rules, and why neither is optional
 *
 * **The answer key never leaves the server before it can do no harm.** Not "the screen does not
 * show it": a field in a response has been published, and anyone can read a network tab. The
 * learner-facing read is an explicit projection with no `isCorrect` in it, and a test reads
 * that function's source to keep it that way.
 *
 * **Scoring happens here.** The client sends which options were chosen and nothing else — no
 * score, no pass flag. That is not distrust of the frontend; it is that the frontend runs on
 * the learner's machine, so anything it computes is a claim. `scoreAttempt` is the same shared
 * function the mock used, so the arithmetic is identical and unit-tested.
 *
 * ## The gate
 *
 * Opening the check and submitting one are the same question — "may this learner attempt this
 * now?" — so they share one function. Getting it wrong in either place is the whole hole.
 */

interface Eligible {
  assessment: KnowledgeAssessment;
  attemptsUsed: number;
}

/**
 * May this learner attempt this knowledge check?
 *
 * `lock` serialises concurrent submissions on the learner's progress row. The read path does
 * not need it; the write path cannot do without it, or two tabs both see "one attempt left".
 */
async function eligible(ctx: RequestContext, tx: Tx, moduleId: string, lock: boolean): Promise<Eligible> {
  if (!(await hasAssignment(tx, ctx.userId, moduleId))) {
    throw new ServiceError("NOT_FOUND", "Knowledge check not found.");
  }
  const assessment = await content.findAssessment(tx, moduleId);
  // No knowledge check, or one with nothing in it, is nothing to attempt.
  if (!assessment || assessment.questions.length === 0) {
    throw new ServiceError("NOT_FOUND", "Knowledge check not found.");
  }

  // Take the lock before reading, so a concurrent submission waits here rather than racing
  // past the attempt count below.
  if (lock) await learning.lockProgressForUpdate(tx, ctx.userId, moduleId);
  const progress = await learning.findProgress(tx, ctx.userId, moduleId);
  if (!progress?.videoCompleted) {
    throw new ServiceError("VALIDATION", "Watch the whole scenario before taking the knowledge check.");
  }

  const attempts = await learning.listAttempts(tx, ctx.userId, assessment.id);
  if (attempts.some((a) => a.passed)) {
    throw new ServiceError("VALIDATION", "You've already passed this knowledge check.");
  }
  if (attemptsRemaining(assessment, attempts.length) === 0) {
    throw new ServiceError("VALIDATION", "You've used all your attempts. Contact your facility administrator.");
  }
  return { assessment, attemptsUsed: attempts.length };
}

function requireLearner(ctx: RequestContext): string {
  if (ctx.role !== "LEARNER" || !ctx.facilityId) {
    throw new ServiceError("NOT_FOUND", "Knowledge check not found.");
  }
  return ctx.facilityId;
}

export async function getMyAssessment(ctx: RequestContext, moduleId: string): Promise<LearnerAssessment> {
  requireLearner(ctx);
  return withRequestContext(ctx, async (tx) => {
    const { assessment, attemptsUsed } = await eligible(ctx, tx, moduleId, false);
    // Read through the learner-facing projection, not through `assessment`, which holds the key.
    const questions = await learning.listQuestionsForLearner(tx, assessment.id);
    return {
      id: assessment.id,
      moduleId,
      passPercent: assessment.passPercent,
      attemptsUsed,
      attemptsRemaining: attemptsRemaining(assessment, attemptsUsed),
      questions,
    };
  });
}

export async function submitAssessment(
  ctx: RequestContext,
  moduleId: string,
  answers: Record<string, string>,
): Promise<AssessmentResult> {
  const facilityId = requireLearner(ctx);
  return withRequestContext(ctx, async (tx) => {
    const { assessment, attemptsUsed } = await eligible(ctx, tx, moduleId, true);

    // Every question answered, and every answer one of that question's own options. Without the
    // second check a learner could send another question's option id: both are real rows, the
    // foreign key would accept it, and the attempt would be graded against nonsense.
    const unanswered = assessment.questions.filter((q) => !answers[q.id]);
    if (unanswered.length) {
      throw new ServiceError("VALIDATION", `Answer every question before submitting (${unanswered.length} left).`);
    }
    for (const question of assessment.questions) {
      if (!question.options.some((o) => o.id === answers[question.id])) {
        throw new ServiceError("VALIDATION", "That answer doesn't belong to this question.");
      }
    }
    // Answers to questions that are not in this check are discarded rather than stored.
    const own = Object.fromEntries(assessment.questions.map((q) => [q.id, answers[q.id]]));

    const score = scoreAttempt(assessment, own);
    const attempt = await learning.insertAttempt(tx, {
      id: newId(ID_PREFIXES.attempt),
      userId: ctx.userId,
      assessmentId: assessment.id,
      facilityId,
      scorePercent: score.scorePercent,
      passed: score.passed,
      answers: own,
    });

    const actor = await activity.actorName(tx, ctx.userId);
    const trainingModule = await content.findModule(tx, moduleId);
    const title = trainingModule?.title ?? "a module";
    await activity.recordEvent(tx, {
      type: "ASSESSMENT_SUBMITTED",
      actorId: ctx.userId,
      facilityId,
      message: `${actor} scored ${score.scorePercent}% on ${title}`,
    });

    if (score.passed) {
      await learning.markCompleted(tx, ctx.userId, moduleId);
      await activity.recordEvent(tx, {
        type: "MODULE_COMPLETED",
        actorId: ctx.userId,
        facilityId,
        message: `${actor} completed ${title}`,
      });
    }

    const remaining = attemptsRemaining(assessment, attemptsUsed + 1);
    // The key is revealed only when it can no longer help: the learner has passed, or has no
    // attempt left to use it on.
    const answersRevealed = score.passed || remaining === 0;

    return {
      attempt,
      correctCount: score.correctCount,
      total: score.total,
      passPercent: assessment.passPercent,
      attemptsRemaining: score.passed ? null : remaining,
      answersRevealed,
      review: assessment.questions.map((q) => {
        const chosen = q.options.find((o) => o.id === own[q.id]);
        return {
          questionId: q.id,
          text: q.text,
          chosenLabel: chosen?.label ?? null,
          correct: score.correctness[q.id],
          ...(answersRevealed
            ? { correctLabel: q.options.find((o) => o.isCorrect)?.label, feedback: q.feedback }
            : {}),
        };
      }),
    };
  });
}
