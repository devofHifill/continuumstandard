import { describe, expect, it } from "vitest";
import { answerOptions, assessmentQuestions, checkpointOptions, decisionCheckpoints } from "../db/schema";

/**
 * What the playback bundle is allowed to contain (B4.4).
 *
 * The handover asked the server to hold feedback back until a learner answers (§2): the mock
 * sends every rationale up front, which is fine in a demo and wrong in a product, because
 * anything sent to the browser has been published whether or not the screen draws it.
 *
 * `listCheckpointsForPlayback` does that by **selecting columns explicitly**. That is easy to
 * undo by accident — someone adds a field, or swaps the projection for `select()` because it
 * is shorter, and the feedback starts shipping again with nothing to show for it. These tests
 * read the source of that function and fail if the two feedback columns reappear in it.
 *
 * Testing source text is unusual and deliberate: the property being protected is "this column
 * is not in this query", and no amount of exercising the function with seed data would notice
 * if a later edit put it back.
 */

// Imported lazily so the module's own `server-only` guard does not fire under the test runner.
async function playbackSource(): Promise<string> {
  const repository = await import("./learning");
  return repository.listCheckpointsForPlayback.toString();
}

async function learnerQuestionsSource(): Promise<string> {
  const repository = await import("./learning");
  return repository.listQuestionsForLearner.toString();
}

describe("the playback projection", () => {
  it("does not select the general rationale", async () => {
    expect(await playbackSource()).not.toContain("generalRationale");
  });

  it("does not select an option's rationale", async () => {
    const source = await playbackSource();
    // `rationale` appears in the comments; the column reference would be `checkpointOptions.rationale`.
    expect(source).not.toMatch(/checkpointOptions\s*\.\s*rationale/);
    expect(source).not.toMatch(/decisionCheckpoints\s*\.\s*generalRationale/);
  });

  it("still selects what the player cannot draw without", async () => {
    const source = await playbackSource();
    for (const column of ["timestampSec", "prompt", "label"]) {
      expect(source).toContain(column);
    }
  });

  it("guards the right field names, so a rename cannot quietly void these tests", () => {
    // The assertions above match TypeScript property names, which is what the query is written
    // in; Drizzle converts to snake_case at query time via the config's `casing` option, so
    // `.name` here is the property, not the column. If either field is renamed these fail, and
    // whoever renames it learns that the string assertions above have gone stale.
    expect(Object.keys(decisionCheckpoints)).toContain("generalRationale");
    expect(Object.keys(checkpointOptions)).toContain("rationale");
  });
});

/**
 * What the learner-facing knowledge check is allowed to contain (B4.6).
 *
 * This is the highest-stakes projection in the codebase: one wrong column and the response
 * that sets a test also answers it. `listQuestionsForLearner` names its columns for that
 * reason, and these tests fail if the answer key or the per-question feedback appears in it.
 *
 * `content.findAssessment` *does* return the key — the editor and the scorer need it — so the
 * protection is not "the key is unreachable" but "this particular query does not fetch it".
 * That distinction is exactly what a reviewer skims past, and what a later edit undoes.
 */
describe("the learner's view of a knowledge check", () => {
  it("does not select the answer key", async () => {
    const source = await learnerQuestionsSource();
    expect(source).not.toContain("isCorrect");
    expect(source).not.toMatch(/answerOptions\s*\.\s*isCorrect/);
  });

  it("does not select the per-question feedback either", async () => {
    // Feedback explains the right answer, so sending it early gives the game away too.
    const source = await learnerQuestionsSource();
    expect(source).not.toMatch(/assessmentQuestions\s*\.\s*feedback/);
  });

  it("still selects what the quiz screen cannot be drawn without", async () => {
    const source = await learnerQuestionsSource();
    for (const column of ["text", "label", "sortOrder"]) {
      expect(source).toContain(column);
    }
  });

  it("guards the right field names", () => {
    expect(Object.keys(answerOptions)).toContain("isCorrect");
    expect(Object.keys(assessmentQuestions)).toContain("feedback");
  });
});

/**
 * Where the rationale hold-back for review lives (B4.7).
 *
 * B4.6 could keep the answer key out of a response by not selecting the column. This one
 * cannot: the same query must return a rationale for an answered decision and withhold it for
 * an unanswered one, in the same result set. So the condition is pushed into SQL as a `CASE`
 * over the left-joined response, which means an unearned rationale is never read out of the
 * table \u2014 rather than being fetched and dropped in a later `map` that an edit could remove
 * without any test noticing.
 *
 * These tests pin *where* the decision is made. That it produces the right answer is proved
 * over HTTP against real rows.
 */
describe("rationales for review", () => {
  async function reviewSource(): Promise<string> {
    const repository = await import("./learning");
    return repository.listCheckpointsForReview.toString();
  }

  it("decides in SQL, on whether a response exists", async () => {
    const source = await reviewSource();
    expect(source).toContain("CASE WHEN");
    expect(source).toContain("IS NOT NULL");
  });

  it("lifts the hold-back only for an explicit reveal", async () => {
    const source = await reviewSource();
    // Both rationale columns are chosen by the same flag; neither is selected unconditionally.
    expect(source.match(/revealAll/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("guards the right field names", () => {
    expect(Object.keys(decisionCheckpoints)).toContain("generalRationale");
    expect(Object.keys(checkpointOptions)).toContain("rationale");
  });
});
