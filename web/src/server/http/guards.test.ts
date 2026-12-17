import { describe, expect, it } from "vitest";
import { ServiceError } from "@/lib/data/service";
import type { RequestContext } from "../db/context";
import { assertSameFacility, requireAdmin, requireSuperAdmin, resolveFacility } from "./guards";

/**
 * The authorisation rules (B3.1), tested as pure functions.
 *
 * What matters here is not that they refuse, but **how** they refuse: 403 says "not you", 404
 * says "no such thing", and mixing them up turns the API into a way of discovering which
 * facilities and people exist (handover §2). That distinction is the thing worth locking down.
 */

const superAdmin: RequestContext = { userId: "usr-super", role: "SUPER_ADMIN", facilityId: null };
const harborAdmin: RequestContext = {
  userId: "usr-h-admin",
  role: "FACILITY_ADMIN",
  facilityId: "fac-harbor",
};
const learner: RequestContext = { userId: "usr-h-l1", role: "LEARNER", facilityId: "fac-harbor" };

/** The `code` of the ServiceError a call throws, or "none". */
function codeOf(fn: () => unknown): string {
  try {
    fn();
    return "none";
  } catch (e) {
    return e instanceof ServiceError ? e.code : "not-a-service-error";
  }
}

describe("role guards", () => {
  it("lets a Super Admin through both gates", () => {
    expect(codeOf(() => requireSuperAdmin(superAdmin))).toBe("none");
    expect(codeOf(() => requireAdmin(superAdmin))).toBe("none");
  });

  it("keeps a Facility Admin out of platform administration", () => {
    expect(codeOf(() => requireSuperAdmin(harborAdmin))).toBe("FORBIDDEN");
    expect(codeOf(() => requireAdmin(harborAdmin))).toBe("none");
  });

  it("keeps a learner out of both", () => {
    expect(codeOf(() => requireSuperAdmin(learner))).toBe("FORBIDDEN");
    expect(codeOf(() => requireAdmin(learner))).toBe("FORBIDDEN");
  });
});

describe("resolveFacility", () => {
  it("ignores what a Facility Admin asks for and uses their own facility", () => {
    expect(resolveFacility(harborAdmin)).toBe("fac-harbor");
    expect(resolveFacility(harborAdmin, "fac-harbor")).toBe("fac-harbor");
  });

  it("answers 404, not 403, when a Facility Admin names another facility", () => {
    // The whole point: 403 would confirm that fac-pinecrest exists.
    expect(codeOf(() => resolveFacility(harborAdmin, "fac-pinecrest"))).toBe("NOT_FOUND");
  });

  it("makes a Super Admin name the facility, as a form error", () => {
    expect(resolveFacility(superAdmin, "fac-pinecrest")).toBe("fac-pinecrest");
    // Not FORBIDDEN or NOT_FOUND: nothing was refused and nothing is hidden, the request is
    // simply incomplete, and the screen shows "Choose a facility." next to the field.
    expect(codeOf(() => resolveFacility(superAdmin))).toBe("VALIDATION");
  });

  it("refuses a learner outright", () => {
    expect(codeOf(() => resolveFacility(learner, "fac-harbor"))).toBe("FORBIDDEN");
  });
});

describe("assertSameFacility", () => {
  it("lets a Super Admin act anywhere, including on platform-level records", () => {
    expect(codeOf(() => assertSameFacility(superAdmin, "fac-pinecrest", "Learner"))).toBe("none");
    expect(codeOf(() => assertSameFacility(superAdmin, null, "Lead"))).toBe("none");
  });

  it("hides another facility's record from a Facility Admin", () => {
    expect(codeOf(() => assertSameFacility(harborAdmin, "fac-harbor", "Learner"))).toBe("none");
    expect(codeOf(() => assertSameFacility(harborAdmin, "fac-pinecrest", "Learner"))).toBe("NOT_FOUND");
    // A record belonging to no facility is a platform record, so it is not theirs either.
    expect(codeOf(() => assertSameFacility(harborAdmin, null, "Lead"))).toBe("NOT_FOUND");
  });
});
