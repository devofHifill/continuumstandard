import "server-only";
import { attemptsRemaining, deriveStatus } from "@/lib/learning";
import type { AssignmentRow, AttentionItem, FacilitySummary } from "@/lib/data/service";
import { ServiceError } from "@/lib/data/service";
import type { ProgressStatus, UserStatus } from "@/lib/types";
import { withRequestContext, type RequestContext } from "../db/context";
import { resolveFacility } from "../http/guards";
import * as accounts from "../repositories/accounts";
import * as activity from "../repositories/activity";
import * as reports from "../repositories/reports";

/**
 * Facility reports (B4.7): the assignment table and the summary above it.
 *
 * **The summary is counted from the rows the table shows.** Not from its own queries. A
 * dashboard saying "14 completed" above a table in which thirteen rows read COMPLETED is the
 * kind of defect nobody can debug from a bug report, and the only structural defence is for
 * both numbers to come from one list. It costs one query over a facility's assignments, which
 * the table needs anyway.
 *
 * **Status is derived, not read.** `coalesce(progress.status, 'NOT_STARTED')` is the player's
 * record; `deriveStatus` is the truth, because a module whose questions were removed completes
 * on the video and a passed check completes a module the player never marked. The learner's own
 * card and this table therefore agree by running the same function.
 */

function toRow(r: reports.AssignmentReportRow): AssignmentRow {
  const hasAssessment = r.questionCount > 0;
  const status: ProgressStatus = deriveStatus(
    { status: r.storedStatus, videoCompleted: r.videoCompleted },
    hasAssessment,
    r.passedAny ? [{ passed: true }] : [],
  );
  const remaining = hasAssessment ? attemptsRemaining({ maxAttempts: r.maxAttempts }, r.attemptsCount) : null;

  return {
    assignmentId: r.assignmentId,
    learner: {
      id: r.learner.id,
      name: r.learner.name,
      email: r.learner.email,
      status: r.learner.status as UserStatus,
      ...(r.learner.jobTitle ? { jobTitle: r.learner.jobTitle } : {}),
    },
    module: { id: r.module.id, title: r.module.title, category: r.module.category },
    assignedAt: r.assignedAt.toISOString(),
    assignedByName: r.assignedByName,
    status,
    answeredCount: r.answeredCount,
    checkpointCount: r.checkpointCount,
    bestScorePercent: r.bestScorePercent,
    attemptsCount: r.attemptsCount,
    passPercent: r.passPercent,
    // Out of attempts and still not passed. Someone has to let them try again, which is why
    // this is the loudest thing on the summary.
    lockedOut: remaining === 0 && !r.passedAny,
    ...(r.completedAt ? { completedAt: r.completedAt.toISOString() } : {}),
  };
}

export async function listFacilityAssignments(
  ctx: RequestContext,
  requestedFacilityId?: string,
): Promise<AssignmentRow[]> {
  const facilityId = resolveFacility(ctx, requestedFacilityId);
  return withRequestContext(ctx, async (tx) => (await reports.listAssignmentRows(tx, facilityId)).map(toRow));
}

export async function getFacilitySummary(
  ctx: RequestContext,
  requestedFacilityId?: string,
): Promise<FacilitySummary> {
  const facilityId = resolveFacility(ctx, requestedFacilityId);
  return withRequestContext(ctx, async (tx) => {
    const facility = await accounts.findFacility(tx, facilityId);
    // A Super Admin may name a facility that does not exist; RLS hides another admin's.
    if (!facility) throw new ServiceError("NOT_FOUND", "Facility not found.");

    const [rawRows, learners, invited, recentActivity] = await Promise.all([
      reports.listAssignmentRows(tx, facilityId),
      reports.countLearners(tx, facilityId),
      reports.listPendingInvites(tx, facilityId),
      activity.listEvents(tx, { facilityId, limit: 8 }),
    ]);
    const rows = rawRows.map(toRow);

    const count = (s: ProgressStatus) => rows.filter((r) => r.status === s).length;
    const completed = count("COMPLETED");
    const scores = rows.map((r) => r.bestScorePercent).filter((s): s is number => s !== null);
    const live = rows.filter((r) => r.learner.status !== "DEACTIVATED");

    const attention: AttentionItem[] = [
      ...invited.map((u) => ({
        kind: "INVITE_PENDING" as const,
        userId: u.id,
        userName: u.name,
        detail: "Hasn't set up their account yet",
      })),
      ...live
        .filter((r) => r.lockedOut)
        .map((r) => ({
          kind: "LOCKED_OUT" as const,
          userId: r.learner.id,
          userName: r.learner.name,
          moduleTitle: r.module.title,
          detail: "Used all knowledge-check attempts",
        })),
      ...live
        .filter((r) => !r.lockedOut && r.status !== "COMPLETED" && r.attemptsCount > 0)
        .map((r) => ({
          kind: "FAILED_CHECK" as const,
          userId: r.learner.id,
          userName: r.learner.name,
          moduleTitle: r.module.title,
          detail: `Not passed yet — best ${r.bestScorePercent}% (pass ${r.passPercent}%)`,
        })),
    ];

    return {
      facility,
      learners,
      assignments: {
        total: rows.length,
        notStarted: count("NOT_STARTED"),
        inProgress: count("IN_PROGRESS"),
        completed,
      },
      completionPercent: rows.length ? Math.round((completed / rows.length) * 100) : 0,
      averageScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
      attention,
      recentActivity,
    };
  });
}
