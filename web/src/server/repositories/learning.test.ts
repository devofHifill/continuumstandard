import { describe, expect, it } from "vitest";
import { checkpointOptions, decisionCheckpoints } from "../db/schema";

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
