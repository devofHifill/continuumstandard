import "server-only";
import type { Facility } from "@/lib/types";
import type { FacilityInput, FacilityRow } from "@/lib/data/service";
import { withRequestContext, type RequestContext } from "../db/context";
import { ID_PREFIXES, newId } from "../db/ids";
import { notFound, validation } from "../http/errors";
import { requireSuperAdmin } from "../http/guards";
import * as accounts from "../repositories/accounts";
import { actorName, recordEvent } from "../repositories/activity";
import { deleteSessionsForUser } from "../repositories/auth";
import { users } from "../db/schema";
import { eq } from "drizzle-orm";

/**
 * Facilities (B3.3). Super Admin only — a facility is the tenant itself, so creating and
 * switching one off is platform administration, not facility administration.
 *
 * Each operation is one transaction: the change and the activity line that records it are
 * written together or not at all (B3.7).
 */

export async function listFacilities(ctx: RequestContext): Promise<FacilityRow[]> {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, (tx) => accounts.listFacilityRows(tx));
}

export async function createFacility(
  ctx: RequestContext,
  input: FacilityInput,
): Promise<Facility> {
  requireSuperAdmin(ctx);

  return withRequestContext(ctx, async (tx) => {
    if (await accounts.facilityNameTaken(tx, input.name)) {
      throw validation("A facility with this name already exists.");
    }

    const facility = await accounts.insertFacility(tx, {
      id: newId(ID_PREFIXES.facility),
      name: input.name,
      contactName: input.contactName,
      contactEmail: input.contactEmail,
      phone: input.phone,
      isActive: true,
    });

    await recordEvent(tx, {
      type: "FACILITY_CREATED",
      actorId: ctx.userId,
      facilityId: facility.id,
      message: `Facility ${facility.name} created`,
    });

    return facility;
  });
}

export async function updateFacility(
  ctx: RequestContext,
  id: string,
  input: FacilityInput,
): Promise<Facility> {
  requireSuperAdmin(ctx);

  return withRequestContext(ctx, async (tx) => {
    if (!(await accounts.findFacility(tx, id))) throw notFound("Facility not found.");
    if (await accounts.facilityNameTaken(tx, input.name, id)) {
      throw validation("A facility with this name already exists.");
    }

    return accounts.updateFacilityRow(tx, id, {
      name: input.name,
      contactName: input.contactName,
      contactEmail: input.contactEmail,
      phone: input.phone,
    });
  });
}

/**
 * Switch a facility on or off (B3.3).
 *
 * Switching off is the platform's blunt instrument: nobody in the facility can sign in, and
 * everyone already signed in is signed out. **Nothing is deleted** — the client's records,
 * their learners' history and their completions all stay exactly where they were, because the
 * usual reason to do this is a billing or contract pause, not a departure (handover §2).
 *
 * The sign-out is immediate because the rows go. Even without it the lock would hold:
 * `resolveSession` re-reads the account and its facility on every request and refuses one
 * whose facility is off (B2.3). Deleting the sessions makes it instant rather than merely
 * certain, and it is one transaction with the flag so there is no window between them.
 */
export async function setFacilityActive(
  ctx: RequestContext,
  id: string,
  active: boolean,
): Promise<Facility> {
  requireSuperAdmin(ctx);

  return withRequestContext(ctx, async (tx) => {
    const existing = await accounts.findFacility(tx, id);
    if (!existing) throw notFound("Facility not found.");

    const facility = await accounts.updateFacilityRow(tx, id, { isActive: active });

    if (!active) {
      const members = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.facilityId, id));
      for (const member of members) await deleteSessionsForUser(member.id, tx);
    }

    await recordEvent(tx, {
      type: active ? "FACILITY_REACTIVATED" : "FACILITY_DEACTIVATED",
      actorId: ctx.userId,
      facilityId: id,
      message: `${await actorName(tx, ctx.userId)} ${active ? "reactivated" : "deactivated"} ${facility.name}`,
    });

    return facility;
  });
}
