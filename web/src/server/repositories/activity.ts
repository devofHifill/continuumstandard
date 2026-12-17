import "server-only";
import { and, desc, eq, lte } from "drizzle-orm";
import type { ActivityEvent } from "@/lib/types";
import type { Tx } from "../db/context";
import { ID_PREFIXES, newId } from "../db/ids";
import { activityEvents, users } from "../db/schema";

/**
 * The activity feed (B3.7, scope §6.2 "audit … where practical").
 *
 * Every function here takes the caller's transaction rather than opening its own. That is the
 * whole design: an event is written **in the same transaction as the thing it records**, so
 * the feed cannot claim a learner was added if adding them was rolled back, and cannot stay
 * silent about one that succeeded. An audit line written afterwards, in its own transaction,
 * is a line that can disagree with the data.
 *
 * `message` is composed now and stored as text, deliberately denormalised. Rendering it later
 * from ids would make yesterday's events change when someone is renamed — and would break
 * entirely once the referenced row is gone, which is why both foreign keys are ON DELETE SET
 * NULL (B1.1).
 */

export type ActivityType = ActivityEvent["type"];

export async function recordEvent(
  tx: Tx,
  input: { type: ActivityType; actorId: string | null; facilityId: string | null; message: string },
): Promise<void> {
  await tx.insert(activityEvents).values({ id: newId(ID_PREFIXES.activity), ...input });
}

/**
 * The actor's own name, for the message text ("Dana Whitfield added learner …").
 *
 * Read inside the transaction rather than taken from the session so the line reflects the
 * name as it is in the database at the moment of the action. Falls back rather than throwing:
 * a missing name must never be the reason an administrative action fails.
 */
export async function actorName(tx: Tx, userId: string): Promise<string> {
  const rows = await tx.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  return rows[0]?.name ?? "An administrator";
}

export interface ActivityFilter {
  facilityId?: string;
  /** Events this person caused — how a learner reads their own activity (B4.7). */
  actorId?: string;
  type?: ActivityType;
  limit?: number;
  before?: Date;
}

export async function listEvents(tx: Tx, filter: ActivityFilter = {}): Promise<ActivityEvent[]> {
  const where = [
    filter.facilityId ? eq(activityEvents.facilityId, filter.facilityId) : undefined,
    filter.actorId ? eq(activityEvents.actorId, filter.actorId) : undefined,
    filter.type ? eq(activityEvents.type, filter.type) : undefined,
    filter.before ? lte(activityEvents.createdAt, filter.before) : undefined,
  ].filter((c) => c !== undefined);

  const rows = await tx
    .select()
    .from(activityEvents)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(activityEvents.createdAt), desc(activityEvents.id))
    .limit(Math.min(filter.limit ?? 200, 500));

  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    actorId: r.actorId,
    facilityId: r.facilityId,
    message: r.message,
    createdAt: r.createdAt.toISOString(),
  }));
}
