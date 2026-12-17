import { describe, expect, it } from "vitest";
import { isForeignKeyViolation, isUniqueViolation } from "./errors";

/**
 * Recognising a foreign-key refusal (B4.1).
 *
 * "Content a learner has answered cannot be deleted" is a database rule: the learning tables
 * point at checkpoints, options and questions with ON DELETE RESTRICT. So the rule arrives as
 * error 23503, wrapped by Drizzle exactly as the unique violation is — and if it is not
 * recognised, an author who removes an answered question sees a 500 rather than being told
 * why they cannot.
 *
 * The two codes must not be confused for one another: one means "that already exists" and the
 * other "that is still in use", and they lead to different sentences.
 */
const pgError = (code: string, constraint: string) =>
  Object.assign(new Error(`violates constraint "${constraint}"`), { code, constraint });

const drizzleWrapped = (inner: Error) =>
  Object.assign(new Error('Failed query: delete from "assessment_questions" ...'), { cause: inner });

describe("isForeignKeyViolation", () => {
  it("sees through Drizzle's wrapper", () => {
    const e = drizzleWrapped(pgError("23503", "attempt_answers_question_id_fkey"));
    expect(isForeignKeyViolation(e)).toBe(true);
    expect(isForeignKeyViolation(e, "attempt_answers_question_id_fkey")).toBe(true);
  });

  it("recognises an unwrapped driver error", () => {
    expect(isForeignKeyViolation(pgError("23503", "x"))).toBe(true);
  });

  it("does not confuse a unique violation for a foreign key", () => {
    const unique = drizzleWrapped(pgError("23505", "users_email_lower_unique"));
    expect(isForeignKeyViolation(unique)).toBe(false);
    expect(isUniqueViolation(unique)).toBe(true);
  });

  it("does not confuse a foreign key for a unique violation", () => {
    const fk = drizzleWrapped(pgError("23503", "checkpoint_responses_option_id_fkey"));
    expect(isUniqueViolation(fk)).toBe(false);
    expect(isForeignKeyViolation(fk)).toBe(true);
  });

  it("is false for anything else, and does not spin on a cause loop", () => {
    expect(isForeignKeyViolation(new Error("boom"))).toBe(false);
    expect(isForeignKeyViolation(null)).toBe(false);
    const loop = new Error("loop") as Error & { cause?: unknown };
    loop.cause = loop;
    expect(isForeignKeyViolation(loop)).toBe(false);
  });
});
