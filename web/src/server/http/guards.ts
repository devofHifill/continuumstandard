import "server-only";
import type { RequestContext } from "../db/context";
import { forbidden, notFound, validation } from "./errors";

/**
 * Who may do what, and to which facility (B3.1).
 *
 * `authedRoute` has already proved there is a session and built the `RequestContext`. These
 * guards are the next question: is this caller allowed to perform *this* operation, and —
 * when the operation names a facility — is that the facility they are entitled to act on.
 *
 * Three rules hold everywhere in the API and are easiest to see collected in one file:
 *
 * 1. **The facility comes from the session.** A `facilityId` in a path or a body is a request,
 *    never an authority (handover §2). `resolveFacility` is the only place that reconciles the
 *    two, and for a Facility Admin the session always wins.
 * 2. **Another facility's data is a 404, not a 403.** A 403 confirms the thing exists; a 404
 *    says nothing. Handover §2 makes this explicit, and it is why `resolveFacility` and
 *    `assertSameFacility` throw NOT_FOUND rather than FORBIDDEN for a mismatch.
 * 3. **A role that cannot perform an operation at all gets a 403.** That is a statement about
 *    the caller, not about any record, so it leaks nothing: a learner calling an admin
 *    endpoint learns only what they already knew about their own role.
 */

export function requireSuperAdmin(ctx: RequestContext): void {
  if (ctx.role !== "SUPER_ADMIN") throw forbidden("Only platform administrators can do this.");
}

/** Any administrator: a Facility Admin in their own facility, or a Super Admin anywhere. */
export function requireAdmin(ctx: RequestContext): void {
  if (ctx.role === "LEARNER") throw forbidden("You don't have access to this.");
}

/**
 * Which facility this request is about.
 *
 * A Facility Admin may only ever act on their own, so a request naming a different one is
 * answered as if that facility did not exist. A Super Admin belongs to none and must
 * therefore say which they mean — the missing-facility case is a VALIDATION error because it
 * is a malformed request, not a hidden record.
 */
export function resolveFacility(ctx: RequestContext, requested?: string | null): string {
  requireAdmin(ctx);

  if (ctx.role === "FACILITY_ADMIN") {
    if (!ctx.facilityId) throw forbidden("Your account isn't attached to a facility.");
    if (requested && requested !== ctx.facilityId) throw notFound("Facility not found.");
    return ctx.facilityId;
  }

  if (!requested) throw validation("Choose a facility.");
  return requested;
}

/**
 * A record the caller may act on, by its facility. Used after a record has been read, where
 * row-level security has already filtered by facility — this is the application layer saying
 * the same thing a second time, which is the whole point of BD5's two locks.
 */
export function assertSameFacility(ctx: RequestContext, facilityId: string | null, what: string): void {
  if (ctx.role === "SUPER_ADMIN") return;
  if (!facilityId || facilityId !== ctx.facilityId) throw notFound(`${what} not found.`);
}
