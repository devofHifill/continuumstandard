import "server-only";
import {
  assessmentProblems,
  checkpointProblems,
  isSafeMediaUrl,
  moduleDetailProblems,
  publishProblems,
  type AssessmentDraft,
  type CheckpointDraft,
} from "@/lib/content";
import type { ModuleStatus, TrainingModule } from "@/lib/types";
import { ServiceError } from "@/lib/data/service";
import type { ModuleEditBundle, ModuleRow, VideoInput } from "@/lib/data/service";
import { withRequestContext, type RequestContext, type Tx } from "../db/context";
import { isForeignKeyViolation } from "../db/errors";
import { ID_PREFIXES, newId } from "../db/ids";
import { requireAdmin, requireSuperAdmin } from "../http/guards";
import * as activity from "../repositories/activity";
import * as content from "../repositories/content";
import { toPlayableVideo } from "../media/playable";
import type { ModuleDetails } from "../repositories/content";

/**
 * Training content (B4.1–B4.2) — Super Admin only (D12).
 *
 * The rules live in `src/lib/content.ts` and are imported, not reimplemented. The editor
 * calls the same functions for instant feedback, so a field the screen accepts is a field the
 * server accepts, and the messages the learner-facing author reads are written once. That was
 * the whole point of putting them in `lib/` when the mock was built (BD12).
 *
 * What this layer adds is everything the browser cannot be trusted with: the role check, the
 * ids, and the referential rules that depend on what learners have already done.
 */

/** The editor sends `new-…` for items the author has just added. */
const isNew = (id: string) => id.startsWith("new-");

function fail(problems: string[]): never {
  // Three at a time: a wall of validation text helps nobody, and the editor shows the rest
  // against the fields themselves.
  throw new ServiceError("VALIDATION", problems.slice(0, 3).join(" "));
}

async function loadModule(tx: Tx, id: string): Promise<TrainingModule> {
  const mod = await content.findModule(tx, id);
  // Content is platform-wide, so there is no facility to hide behind: a module either exists
  // or it does not, and only a Super Admin is ever here to ask.
  if (!mod) throw new ServiceError("NOT_FOUND", "Module not found.");
  return mod;
}

/** Everything the editor screen needs, including what it may not delete. */
async function buildBundle(tx: Tx, id: string): Promise<ModuleEditBundle> {
  const mod = await loadModule(tx, id);
  const video = await content.findVideo(tx, id);
  const [checkpoints, assessment, assignedCount, answered] = await Promise.all([
    video ? content.listCheckpoints(tx, video.id) : Promise.resolve([]),
    content.findAssessment(tx, id),
    content.countAssignments(tx, id),
    content.answeredIds(tx, id),
  ]);

  // The editor's own preview (B5.3's second half). An author has to be able to watch the
  // scenario they are placing decision points on, so the bundle carries a signed URL of its
  // own — a Super Admin is not an assigned learner and never will be.
  //
  // Resolving it here also keeps the publish rules untouched: `publishProblems` asks whether
  // the video has a `sourceUrl`, and a video that resolved to a playable URL has one by
  // definition, whichever of the two routes it came by. A shared, client-facing rule did not
  // need rewriting just because the storage changed.
  const playable = video ? toPlayableVideo(video) : undefined;

  return {
    module: mod,
    video: playable,
    checkpoints,
    assessment,
    assignedCount,
    answeredCheckpointIds: answered.checkpointIds,
    answeredOptionIds: answered.optionIds,
    answeredQuestionIds: answered.questionIds,
    publishProblems: publishProblems({ module: mod, video: playable, checkpoints, assessment }),
  };
}

function cleanDetails(input: ModuleDetails): ModuleDetails {
  const clean: ModuleDetails = {
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.category.trim(),
    learningObjectives: input.learningObjectives.map((o) => o.trim()).filter(Boolean),
    thumbnailUrl: input.thumbnailUrl.trim() || "/thumbnails/mod-intake.svg",
    estimatedMinutes: Math.round(Number(input.estimatedMinutes)),
  };
  const problems = moduleDetailProblems(clean);
  if (!isSafeMediaUrl(clean.thumbnailUrl)) problems.push("Thumbnail must be an https:// link or a site path.");
  if (problems.length) fail(problems);
  return clean;
}

/**
 * Turn the database's refusal into the sentence the author needs.
 *
 * The pre-checks below catch this first and name the item. This is the backstop for the race
 * the pre-check cannot close: a learner answering a decision point between the check and the
 * delete, in another transaction. Rare, and the honest answer is still "you cannot remove
 * that", not a 500.
 */
async function withContentIntegrity<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (isForeignKeyViolation(e)) {
      throw new ServiceError(
        "VALIDATION",
        "Something you removed has already been answered by learners, so it can't be deleted. Reload the editor to see the latest.",
      );
    }
    throw e;
  }
}

// ── Reads ─────────────────────────────────────────────────

export async function listModules(ctx: RequestContext): Promise<ModuleRow[]> {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, (tx) => content.listModuleRows(tx));
}

/**
 * The modules a Facility Admin can choose from when assigning training (B7.5).
 *
 * `listModules` above is the Super Admin's content list and refuses everybody else, which left
 * the assignment picker with no endpoint it was allowed to call. This one is readable by any
 * admin and shows only ACTIVE modules, because `assignTraining` rejects DRAFT and DISABLED
 * ones — offering a choice the next request refuses is worse than not offering it.
 *
 * A Super Admin sees everything, matching the content list they already have.
 */
export async function listAssignableModules(ctx: RequestContext): Promise<TrainingModule[]> {
  requireAdmin(ctx);
  return withRequestContext(ctx, (tx) =>
    content.listModules(tx, { activeOnly: ctx.role !== "SUPER_ADMIN" }),
  );
}

export async function getModuleForEdit(ctx: RequestContext, id: string): Promise<ModuleEditBundle> {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, (tx) => buildBundle(tx, id));
}

// ── Writes ────────────────────────────────────────────────

export async function createModule(ctx: RequestContext, input: ModuleDetails): Promise<TrainingModule> {
  requireSuperAdmin(ctx);
  const clean = cleanDetails(input);
  return withRequestContext(ctx, async (tx) => {
    const mod = await content.insertModule(tx, newId(ID_PREFIXES.module), clean);
    await activity.recordEvent(tx, {
      type: "CONTENT_UPDATED",
      actorId: ctx.userId,
      // Content belongs to no facility, so the event does not either: it belongs to the
      // platform feed, which is what a null facility means here.
      facilityId: null,
      message: `${await activity.actorName(tx, ctx.userId)} created module "${mod.title}" as a draft`,
    });
    return mod;
  });
}

export async function updateModuleDetails(
  ctx: RequestContext,
  id: string,
  input: ModuleDetails,
): Promise<TrainingModule> {
  requireSuperAdmin(ctx);
  const clean = cleanDetails(input);
  return withRequestContext(ctx, async (tx) => {
    await loadModule(tx, id);
    const mod = await content.updateModuleRow(tx, id, clean);
    await activity.recordEvent(tx, {
      type: "CONTENT_UPDATED",
      actorId: ctx.userId,
      facilityId: null,
      message: `${await activity.actorName(tx, ctx.userId)} updated the details of "${mod.title}"`,
    });
    return mod;
  });
}

export async function saveModuleVideo(ctx: RequestContext, id: string, input: VideoInput) {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, async (tx) => {
    const mod = await loadModule(tx, id);
    // Either route may be given; the schema has already refused neither.
    const sourceUrl = input.sourceUrl?.trim() || null;
    const muxPlaybackId = input.muxPlaybackId?.trim() || null;
    const muxAssetId = input.muxAssetId?.trim() || null;
    const posterUrl = input.posterUrl?.trim() || null;
    const captionsUrl = input.captionsUrl?.trim() || null;
    const durationSec = Math.round(Number(input.durationSec));

    const problems: string[] = [];
    // Only a URL we were given can be checked for safety. A Mux playback id is not a URL — the
    // server builds that itself, so there is nothing an author could point at the wrong host.
    if (sourceUrl && !isSafeMediaUrl(sourceUrl)) {
      problems.push("Video link must be an https:// URL (HLS .m3u8 or MP4).");
    }
    // Both at once is not an error to argue about, but it is ambiguous, and the reader of this
    // row should not have to guess which one wins. Mux wins; say so rather than silently pick.
    if (sourceUrl && muxPlaybackId) {
      problems.push("This video has both a link and a Mux id — keep one, so it is clear which plays.");
    }
    if (muxAssetId && !muxPlaybackId) {
      problems.push("A Mux asset id needs its playback id too, or nothing can be played.");
    }
    if (posterUrl && !isSafeMediaUrl(posterUrl)) problems.push("Poster image must be an https:// link or a site path.");
    if (captionsUrl && !isSafeMediaUrl(captionsUrl)) problems.push("Captions file must be an https:// link or a site path.");
    if (!(durationSec > 0)) problems.push("Load the video preview so its length is known.");

    // A shorter video can strand decision points past its end. Refusing here, rather than
    // silently moving or dropping them, keeps the author in charge of their own content.
    const existing = await content.findVideo(tx, id);
    if (existing && durationSec > 0) {
      const late = (await content.listCheckpoints(tx, existing.id)).filter((c) => c.timestampSec >= durationSec);
      if (late.length) {
        problems.push(`${late.length} decision point(s) are after the end of this video — move them first.`);
      }
    }
    if (problems.length) fail(problems);

    const video = await content.upsertVideo(tx, id, existing?.id ?? newId(ID_PREFIXES.video), {
      sourceUrl,
      muxAssetId,
      muxPlaybackId,
      posterUrl,
      captionsUrl,
      durationSec,
    });
    await activity.recordEvent(tx, {
      type: "CONTENT_UPDATED",
      actorId: ctx.userId,
      facilityId: null,
      message: `${await activity.actorName(tx, ctx.userId)} updated the video for "${mod.title}"`,
    });
    // Hand back what the editor can actually play, as the edit bundle does.
    return toPlayableVideo(video);
  });
}

export async function saveCheckpoints(ctx: RequestContext, id: string, drafts: CheckpointDraft[]) {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, async (tx) => {
    const mod = await loadModule(tx, id);
    const video = await content.findVideo(tx, id);
    if (!video) throw new ServiceError("VALIDATION", "Add the scenario video before adding decision points.");

    const problems = checkpointProblems(drafts, video.durationSec);
    if (problems.length) fail(problems);

    const [existing, answered] = await Promise.all([
      content.listCheckpoints(tx, video.id),
      content.answeredIds(tx, id),
    ]);
    const answeredCheckpoints = new Set(answered.checkpointIds);
    const answeredOptions = new Set(answered.optionIds);
    const keptIds = new Set(drafts.map((c) => c.id));
    const keptOptionIds = new Set(drafts.flatMap((c) => c.options.map((o) => o.id)));

    // Name the problem before the database refuses it anonymously.
    const removedAnswered = existing.find((c) => !keptIds.has(c.id) && answeredCheckpoints.has(c.id));
    if (removedAnswered) {
      throw new ServiceError(
        "VALIDATION",
        "A decision point you removed has already been answered by learners, so it can't be deleted.",
      );
    }
    const removedAnsweredOption = existing
      .filter((c) => keptIds.has(c.id))
      .flatMap((c) => c.options)
      .find((o) => !keptOptionIds.has(o.id) && answeredOptions.has(o.id));
    if (removedAnsweredOption) {
      throw new ServiceError(
        "VALIDATION",
        "An answer option you removed has already been chosen by learners, so it can't be deleted.",
      );
    }

    const values = [...drafts]
      .sort((a, b) => a.timestampSec - b.timestampSec)
      .map((c, i) => ({
        id: isNew(c.id) ? newId(ID_PREFIXES.checkpoint) : c.id,
        timestampSec: Math.round(c.timestampSec),
        prompt: c.prompt.trim(),
        generalRationale: c.generalRationale?.trim() || null,
        sortOrder: i + 1,
        options: c.options.map((o, j) => ({
          id: isNew(o.id) ? newId(ID_PREFIXES.checkpointOption) : o.id,
          label: o.label.trim(),
          rationale: o.rationale?.trim() || null,
          sortOrder: j + 1,
        })),
      }));

    const saved = await withContentIntegrity(() => content.replaceCheckpoints(tx, id, video.id, values));
    await activity.recordEvent(tx, {
      type: "CONTENT_UPDATED",
      actorId: ctx.userId,
      facilityId: null,
      message: `${await activity.actorName(tx, ctx.userId)} updated the decision points for "${mod.title}" (${saved.length})`,
    });
    return saved;
  });
}

export async function saveAssessment(ctx: RequestContext, id: string, draft: AssessmentDraft) {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, async (tx) => {
    const mod = await loadModule(tx, id);
    const problems = assessmentProblems(draft);
    if (problems.length) fail(problems);

    const [existing, answered] = await Promise.all([
      content.findAssessment(tx, id),
      content.answeredIds(tx, id),
    ]);
    const answeredQuestions = new Set(answered.questionIds);
    const answeredOptions = new Set(answered.optionIds);
    const keptIds = new Set(draft.questions.map((q) => q.id));
    const keptOptionIds = new Set(draft.questions.flatMap((q) => q.options.map((o) => o.id)));

    if (existing?.questions.some((q) => !keptIds.has(q.id) && answeredQuestions.has(q.id))) {
      throw new ServiceError(
        "VALIDATION",
        "A question you removed has already been answered by learners, so it can't be deleted.",
      );
    }
    if (
      existing?.questions
        .filter((q) => keptIds.has(q.id))
        .flatMap((q) => q.options)
        .some((o) => !keptOptionIds.has(o.id) && answeredOptions.has(o.id))
    ) {
      throw new ServiceError(
        "VALIDATION",
        "An answer you removed has already been chosen by learners, so it can't be deleted.",
      );
    }

    const saved = await withContentIntegrity(() =>
      content.replaceAssessment(tx, id, {
        id: existing?.id ?? newId(ID_PREFIXES.assessment),
        passPercent: draft.passPercent,
        maxAttempts: draft.maxAttempts,
        questions: draft.questions.map((q, i) => ({
          id: isNew(q.id) ? newId(ID_PREFIXES.question) : q.id,
          text: q.text.trim(),
          feedback: q.feedback?.trim() || null,
          sortOrder: i + 1,
          options: q.options.map((o, j) => ({
            id: isNew(o.id) ? newId(ID_PREFIXES.answerOption) : o.id,
            label: o.label.trim(),
            isCorrect: o.isCorrect,
            sortOrder: j + 1,
          })),
        })),
      }),
    );

    const n = saved.questions.length;
    await activity.recordEvent(tx, {
      type: "CONTENT_UPDATED",
      actorId: ctx.userId,
      facilityId: null,
      message: `${await activity.actorName(tx, ctx.userId)} updated the knowledge check for "${mod.title}" (${n} question${n === 1 ? "" : "s"})`,
    });
    return saved;
  });
}

/**
 * Publish, unpublish or disable (B4.2).
 *
 * The three states are not symmetrical, and the asymmetry is the rule worth knowing:
 *
 *  * **ACTIVE** demands that the module be complete — a learner must not open a module with
 *    no video or no questions.
 *  * **DRAFT** is refused once anyone has been assigned the module, because draft content is
 *    editable content and their record points at it. DISABLED is the way back.
 *  * **DISABLED** is always allowed. It stops new assignments and leaves existing ones alone,
 *    which is what "we are retiring this" actually means.
 */
export async function setModuleStatus(
  ctx: RequestContext,
  id: string,
  status: ModuleStatus,
): Promise<TrainingModule> {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, async (tx) => {
    const bundle = await buildBundle(tx, id);
    if (status === "ACTIVE" && bundle.publishProblems.length) {
      fail(["This module isn't ready to publish:", ...bundle.publishProblems]);
    }
    if (status === "DRAFT" && bundle.assignedCount > 0) {
      throw new ServiceError(
        "VALIDATION",
        "This module is already assigned to learners. Disable it instead of moving it back to draft.",
      );
    }

    const mod = await content.setModuleStatusRow(tx, id, status);
    const label = { ACTIVE: "published", DRAFT: "moved to draft", DISABLED: "disabled" }[status];
    await activity.recordEvent(tx, {
      type: "MODULE_STATUS_CHANGED",
      actorId: ctx.userId,
      facilityId: null,
      message: `${await activity.actorName(tx, ctx.userId)} ${label} module "${mod.title}"`,
    });
    return mod;
  });
}
