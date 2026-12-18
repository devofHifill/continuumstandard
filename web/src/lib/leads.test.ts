import { describe, expect, it } from "vitest";
import {
  cleanDemoRequest,
  demoRequestProblems,
  LEAD_DUPLICATE_WINDOW_MS,
  LEAD_LIMITS,
} from "./leads";

/**
 * The demo-request rules (B6.3).
 *
 * These moved out of the mock so the API could apply the same ones. The tests moved with them,
 * which is the point of BD12: one set of rules, one set of tests, two implementations that
 * cannot drift apart without something here failing.
 */

const valid = { name: "Jo Patel", organization: "Acme Recovery", email: "jo@acme.test" };

describe("cleaning what arrived", () => {
  it("trims, lowercases the address and drops empty optionals", () => {
    const lead = cleanDemoRequest({ name: "  Jo  ", organization: " Acme ", email: " JO@ACME.TEST ", phone: "   " });
    expect(lead).toEqual({
      name: "Jo",
      organization: "Acme",
      email: "jo@acme.test",
      phone: undefined,
      facilities: undefined,
      message: undefined,
      source: "website",
    });
  });

  it("caps every field, so a pasted novel cannot become a row", () => {
    const long = "x".repeat(10_000);
    const lead = cleanDemoRequest({ name: long, organization: long, email: long, message: long, source: long });
    expect(lead.name).toHaveLength(LEAD_LIMITS.name);
    expect(lead.organization).toHaveLength(LEAD_LIMITS.organization);
    expect(lead.message).toHaveLength(LEAD_LIMITS.message);
    expect(lead.source).toHaveLength(LEAD_LIMITS.source);
  });

  it("defaults the source rather than leaving it blank", () => {
    expect(cleanDemoRequest(valid).source).toBe("website");
    expect(cleanDemoRequest({ ...valid, source: "contact" }).source).toBe("contact");
  });

  it("accepts a request with nothing in it at all", () => {
    // The API's caller is a stranger who may send any subset of the fields, or none. Cleaning
    // must not throw \u2014 judging comes next, and says something a person can act on.
    expect(() => cleanDemoRequest({})).not.toThrow();
    expect(cleanDemoRequest({}).name).toBe("");
  });
});

describe("what is wrong with it", () => {
  it("accepts the three required fields", () => {
    expect(demoRequestProblems(cleanDemoRequest(valid))).toEqual([]);
  });

  it("asks for a name, an organization and a real address, in the author's words", () => {
    expect(demoRequestProblems(cleanDemoRequest({}))).toEqual([
      "Enter your name.",
      "Enter your facility or organization.",
      "Enter a valid email address.",
    ]);
  });

  it("treats a missing field and an empty one as the same mistake", () => {
    expect(demoRequestProblems(cleanDemoRequest({ ...valid, name: "" }))).toEqual(
      demoRequestProblems(cleanDemoRequest({ organization: valid.organization, email: valid.email })),
    );
  });

  it("rejects the addresses a contact form should reject", () => {
    for (const email of ["jo", "jo@acme", "jo@acme.t", "@acme.test", "jo acme@test.com", ""]) {
      expect(demoRequestProblems(cleanDemoRequest({ ...valid, email }))).toContain(
        "Enter a valid email address.",
      );
    }
  });

  it("does not require a phone number", () => {
    // Every extra required field on a contact form costs enquiries.
    expect(demoRequestProblems(cleanDemoRequest(valid))).toEqual([]);
  });

  it("accepts a one-letter name as wrong but a two-letter one as fine", () => {
    expect(demoRequestProblems(cleanDemoRequest({ ...valid, name: "J" }))).toContain("Enter your name.");
    expect(demoRequestProblems(cleanDemoRequest({ ...valid, name: "Jo" }))).toEqual([]);
  });
});

describe("the duplicate window", () => {
  it("is a minute \u2014 long enough for a double-click, short enough to keep a real second enquiry", () => {
    expect(LEAD_DUPLICATE_WINDOW_MS).toBe(60_000);
  });
});
