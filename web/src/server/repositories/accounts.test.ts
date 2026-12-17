import { describe, expect, it } from "vitest";
import { EMAIL_UNIQUE_INDEX, isUniqueViolation } from "./accounts";

/**
 * Recognising a duplicate email (B3.4, B3.5).
 *
 * This is not a formality. A Facility Admin cannot *see* an account in another facility, so
 * "is this address free?" is answered from inside row-level security and comes back yes. The
 * platform-wide unique index is the only part that sees everything, so the insert is attempted
 * and its failure translated — and if that translation misses, the user gets a 500 instead of
 * "That email address is already in use."
 *
 * Which is what happened: Drizzle wraps the driver's error, so the Postgres code sits on
 * `cause` and the first version of this function, which only looked at the error itself,
 * silently never matched.
 */

/** Shaped like what `pg` raises, wrapped the way Drizzle wraps it. */
const pgUnique = (constraint: string) =>
  Object.assign(new Error("duplicate key value violates unique constraint"), {
    code: "23505",
    constraint,
  });

const drizzleWrapped = (inner: Error) =>
  Object.assign(new Error("Failed query: insert into \"users\" ..."), { cause: inner });

describe("isUniqueViolation", () => {
  it("sees through Drizzle's wrapper to the driver's error", () => {
    expect(isUniqueViolation(drizzleWrapped(pgUnique(EMAIL_UNIQUE_INDEX)))).toBe(true);
    expect(isUniqueViolation(drizzleWrapped(pgUnique(EMAIL_UNIQUE_INDEX)), EMAIL_UNIQUE_INDEX)).toBe(
      true,
    );
  });

  it("still recognises an unwrapped driver error", () => {
    expect(isUniqueViolation(pgUnique(EMAIL_UNIQUE_INDEX), EMAIL_UNIQUE_INDEX)).toBe(true);
  });

  it("does not claim a different constraint", () => {
    // A facility-name clash must not be reported to the user as an email problem.
    expect(isUniqueViolation(drizzleWrapped(pgUnique("facilities_name_unique")), EMAIL_UNIQUE_INDEX)).toBe(
      false,
    );
  });

  it("is false for anything that is not a unique violation", () => {
    expect(isUniqueViolation(new Error("boom"))).toBe(false);
    expect(isUniqueViolation(drizzleWrapped(Object.assign(new Error("fk"), { code: "23503" })))).toBe(
      false,
    );
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation("23505")).toBe(false);
  });

  it("does not spin on a self-referential cause", () => {
    const loop = new Error("loop") as Error & { cause?: unknown };
    loop.cause = loop;
    expect(isUniqueViolation(loop)).toBe(false);
  });
});
