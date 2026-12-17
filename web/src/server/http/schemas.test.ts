import { describe, expect, it } from "vitest";
import { ServiceError } from "@/lib/data/service";
import { assessmentProblems, moduleDetailProblems } from "@/lib/content";
import { activityTypeEnum } from "../db/schema/enums";
import { activityFilterSchema, assessmentSchema, facilityInputSchema, learnerInputSchema, moduleDetailsSchema, parseOrThrow, profileSchema } from "./schemas";

/**
 * Input validation at the boundary (BD11), and the two things B3 found the hard way.
 */

describe("parseOrThrow", () => {
  /**
   * The regression that matters most in this file.
   *
   * It threw a plain `Error` from B2 until B3's first malformed request. `errorResponse`
   * recognises only `ServiceError`, so every bad field on every endpoint came back as **500
   * NETWORK** — the screens showed "Can't reach the server" with a Try again button that could
   * never work, instead of the message beside the field. The assertion is on the *type*,
   * because that is what was wrong; the status follows from it.
   */
  it("throws a VALIDATION ServiceError, never a plain Error", () => {
    let thrown: unknown;
    try {
      parseOrThrow(profileSchema, { name: "" });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(ServiceError);
    expect((thrown as ServiceError).code).toBe("VALIDATION");
  });

  it("passes the schema's own wording through, with no field name glued on", () => {
    // `message` is printed to the user as it arrives (handover §2), so it has to read as a
    // sentence — "name: Enter your name." does not.
    expect(() => parseOrThrow(profileSchema, { name: "" })).toThrow("Enter your name.");
    expect(() => parseOrThrow(facilityInputSchema, { name: "   ", contactName: "A", contactEmail: "a@b.test" })).toThrow(
      "Enter the facility name.",
    );
    expect(() =>
      parseOrThrow(learnerInputSchema, { name: "Noor", email: "not-an-email" }),
    ).toThrow("Enter a valid email address.");
  });

  it("returns the cleaned value when the input is good", () => {
    expect(parseOrThrow(learnerInputSchema, { name: "  Noor Haddad  ", email: " NOOR@X.TEST " })).toEqual({
      name: "Noor Haddad",
      email: "noor@x.test",
      jobTitle: undefined,
    });
  });
});

describe("the schemas themselves", () => {
  it("measures a name after trimming, so spaces are not characters", () => {
    expect(profileSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(profileSchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
    expect(profileSchema.safeParse({ name: "x".repeat(80) }).success).toBe(true);
  });

  it("treats a cleared optional field as absent, not as an empty value", () => {
    // A form posts "" for a field the user emptied; storing that would put a blank string in
    // the database where the type says the key should be missing.
    expect(profileSchema.parse({ name: "Noor", jobTitle: "" }).jobTitle).toBeUndefined();
    expect(profileSchema.parse({ name: "Noor", jobTitle: " Counsellor " }).jobTitle).toBe("Counsellor");
  });

  it("lower-cases emails, because sign-in identity is case-insensitive", () => {
    expect(learnerInputSchema.parse({ name: "A", email: "Noor@Harbor.TEST" }).email).toBe(
      "noor@harbor.test",
    );
  });
});

/**
 * Who owns a rule's wording (B4.1).
 *
 * The content rules in `src/lib/content.ts` are shared with the editor, so an author sees the
 * same sentence while typing as the server sends back. That only holds if the schema does not
 * answer first. It did: `passPercent` carried `min(1)`, and a pass mark of 0 came back as
 * "Too small: expected number to be >=1" — correct, and not a sentence anyone writes.
 *
 * These tests pin the division of labour. The schema takes the shape; the content rules take
 * the limits and the words.
 */
describe("the schemas leave the content rules their own voice", () => {
  it("accepts an out-of-range pass mark so `assessmentProblems` can explain it", () => {
    const parsed = assessmentSchema.parse({ passPercent: 0, questions: [] });
    expect(parsed.passPercent).toBe(0);
    expect(assessmentProblems({ ...parsed, questions: [] })).toContain(
      "Pass mark must be a whole number from 1 to 100.",
    );
  });

  it("accepts a fractional attempt limit, which the content rules then reject by name", () => {
    const parsed = assessmentSchema.parse({ passPercent: 80, maxAttempts: 2.5, questions: [] });
    expect(assessmentProblems({ ...parsed, questions: [] })).toContain(
      "Attempts must be at least 1 (or unlimited).",
    );
  });

  it("keeps null as unlimited retries rather than dropping the key (D6)", () => {
    expect(assessmentSchema.parse({ passPercent: 80, maxAttempts: null, questions: [] }).maxAttempts).toBeNull();
    // An absent key means the same thing, and must not become `undefined` in the column.
    expect(assessmentSchema.parse({ passPercent: 80, questions: [] }).maxAttempts).toBeNull();
  });

  it("accepts 900 minutes so the author is told the real limit", () => {
    const parsed = moduleDetailsSchema.parse({
      title: "T",
      description: "d",
      category: "c",
      estimatedMinutes: 900,
    });
    expect(parsed.estimatedMinutes).toBe(900);
    expect(moduleDetailProblems(parsed)).toContain("Estimated time must be between 1 and 600 minutes.");
  });

  it("still refuses a payload no editor could produce", () => {
    expect(moduleDetailsSchema.safeParse({
      title: "x".repeat(4001),
      description: "d",
      category: "c",
      estimatedMinutes: 5,
    }).success).toBe(false);
    expect(assessmentSchema.safeParse({ passPercent: Number.POSITIVE_INFINITY, questions: [] }).success).toBe(false);
  });
});

/**
 * The activity filter's types are the database's types (B4.8).
 *
 * The first version of `activityFilterSchema` listed the event types from memory and invented
 * three that do not exist, so a filter the frontend sent would have been rejected while a type
 * the server writes would have been unfilterable. This test is here because that mistake is
 * invisible in review: a plausible list of constants looks exactly like a correct one.
 */
describe("the activity filter speaks the database's language", () => {
  it("accepts every type the column can hold", () => {
    for (const type of activityTypeEnum.enumValues) {
      expect(activityFilterSchema.safeParse({ type }).success).toBe(true);
    }
  });

  it("refuses one it cannot hold, with a readable message", () => {
    const result = activityFilterSchema.safeParse({ type: "FACILITY_UPDATED" });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("That isn't an activity type.");
  });

  it("caps how much of the feed one request may take", () => {
    expect(activityFilterSchema.safeParse({ limit: 200 }).success).toBe(true);
    expect(activityFilterSchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(activityFilterSchema.safeParse({ limit: 0 }).success).toBe(false);
  });
});
