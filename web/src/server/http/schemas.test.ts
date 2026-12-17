import { describe, expect, it } from "vitest";
import { ServiceError } from "@/lib/data/service";
import {
  facilityInputSchema,
  learnerInputSchema,
  parseOrThrow,
  profileSchema,
} from "./schemas";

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
