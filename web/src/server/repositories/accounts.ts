import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { Facility, User } from "@/lib/types";
import type { AdminRow, FacilityLearnerRow, FacilityRow } from "@/lib/data/service";
import type { Tx } from "../db/context";
import { activityEvents, facilities, learnerProgress, trainingAssignments, users } from "../db/schema";

/**
 * Facilities and people (B3.3–B3.6).
 *
 * Every function takes the caller's transaction. Services open exactly one per request with
 * `withRequestContext`, so a whole operation — create the account, issue its invite, write the
 * activity line — either happens or does not. It also means row-level security sees the
 * caller's identity on every statement here; none of these functions can be called outside a
 * scoped transaction, which is the point.
 *
 * These queries still filter by facility themselves where it matters. The policies would
 * catch a missing filter, but relying on that alone would make the application layer's rule
 * invisible to anyone reading this file, and BD5 asked for two locks, not one with a spare.
 */

/** Database row → the shape the frontend already understands (`src/lib/types.ts`). */
function toUser(row: typeof users.$inferSelect): User {
  return {
    id: row.id,
    role: row.role,
    facilityId: row.facilityId,
    name: row.name,
    email: row.email,
    // The API returns `undefined`, not null, for an absent job title: the frontend's `User`
    // has `jobTitle?: string`, and the mock omits the key entirely.
    jobTitle: row.jobTitle ?? undefined,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

function toFacility(row: typeof facilities.$inferSelect): Facility {
  return {
    id: row.id,
    name: row.name,
    contactName: row.contactName,
    contactEmail: row.contactEmail,
    phone: row.phone ?? undefined,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Postgres's unique-violation code.
 *
 * Needed because the email check cannot be done by reading first: `users` is behind row-level
 * security, so a Facility Admin asking "is this address taken?" cannot see an account in
 * another facility and would be told no. The unique index is the only component that sees the
 * whole platform, so the insert is attempted and its failure translated. Checking first is
 * still worth doing — it produces the friendly message in the common case — but it is an
 * optimisation, not the guarantee.
 */
export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  // Walk the cause chain. Drizzle wraps the driver's error in a `DrizzleQueryError`, so
  // `e.code` is undefined and the Postgres `23505` sits on `e.cause` — which is why the first
  // version of this function silently never matched and a duplicate email came back as a 500.
  // Bounded, so a self-referential cause cannot spin here.
  let current: unknown = e;
  for (let depth = 0; current != null && depth < 5; depth += 1) {
    const err = current as { code?: string; constraint?: string; cause?: unknown };
    if (err.code === "23505" && (!constraint || err.constraint === constraint)) return true;
    current = err.cause;
  }
  return false;
}

export const EMAIL_UNIQUE_INDEX = "users_email_lower_unique";

// ── facilities ────────────────────────────────────────────────────────────────

export async function findFacility(tx: Tx, id: string): Promise<Facility | null> {
  const rows = await tx.select().from(facilities).where(eq(facilities.id, id)).limit(1);
  return rows[0] ? toFacility(rows[0]) : null;
}

/** Case-insensitive, because two facilities differing only in capitals are a support call. */
export async function facilityNameTaken(tx: Tx, name: string, exceptId?: string): Promise<boolean> {
  const rows = await tx
    .select({ id: facilities.id })
    .from(facilities)
    .where(
      and(
        sql`lower(${facilities.name}) = lower(${name})`,
        exceptId ? ne(facilities.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function insertFacility(
  tx: Tx,
  input: typeof facilities.$inferInsert,
): Promise<Facility> {
  const [row] = await tx.insert(facilities).values(input).returning();
  return toFacility(row);
}

export async function updateFacilityRow(
  tx: Tx,
  id: string,
  patch: Partial<typeof facilities.$inferInsert>,
): Promise<Facility> {
  const rows = await tx.update(facilities).set(patch).where(eq(facilities.id, id)).returning();
  // Assert rather than assume: under row-level security a write the policy disallows affects
  // zero rows and raises nothing (the lesson B2 paid for). Throwing rolls the transaction back.
  if (rows.length !== 1) {
    throw new Error(
      `Updating facility ${id} affected ${rows.length} rows; a row-level security policy is refusing it.`,
    );
  }
  return toFacility(rows[0]);
}

/**
 * The Super Admin's facilities list, with the counts the screen shows.
 *
 * One statement with correlated sub-selects rather than four round trips and a join in
 * TypeScript. At two facilities the difference is nothing; the shape matters because this is
 * the query that grows with the client's business.
 */
export async function listFacilityRows(tx: Tx): Promise<FacilityRow[]> {
  // Every outer reference is qualified **with its table**, and every inner table gets an
  // alias. That is not style. Inside a `sql` template Drizzle renders a column unqualified —
  // `${users.facilityId}` becomes `"facility_id"`, not `"users"."facility_id"` — so the first
  // version of these sub-selects compiled to `WHERE "facility_id" = "id"`, which Postgres
  // happily resolved **inside the subquery**: every row compared a facility id against the
  // subquery table's own primary key. Valid SQL, no error, and every count came back 0.
  const activeStaff = (role: "FACILITY_ADMIN" | "LEARNER") => sql<number>`(
    SELECT count(*) FROM ${users} u
     WHERE u.facility_id = ${facilities}.id
       AND u.role = ${role}
       AND u.status <> 'DEACTIVATED'
  )`;

  const rows = await tx
    .select({
      facility: facilities,
      admins: activeStaff("FACILITY_ADMIN"),
      learners: activeStaff("LEARNER"),
      assignments: sql<number>`(
        SELECT count(*) FROM ${trainingAssignments} a
         WHERE a.facility_id = ${facilities}.id
      )`,
      completed: sql<number>`(
        SELECT count(*) FROM ${trainingAssignments} a
          JOIN ${learnerProgress} p
            ON p.user_id = a.user_id AND p.module_id = a.module_id
         WHERE a.facility_id = ${facilities}.id AND p.status = 'COMPLETED'
      )`,
    })
    .from(facilities)
    .orderBy(asc(facilities.name));

  return rows.map((r) => ({
    facility: toFacility(r.facility),
    admins: Number(r.admins),
    learners: Number(r.learners),
    assignments: Number(r.assignments),
    completionPercent: Number(r.assignments)
      ? Math.round((Number(r.completed) / Number(r.assignments)) * 100)
      : 0,
  }));
}

// ── people ────────────────────────────────────────────────────────────────────

export async function findUser(tx: Tx, id: string): Promise<User | null> {
  const rows = await tx.select().from(users).where(eq(users.id, id)).limit(1);
  return rows[0] ? toUser(rows[0]) : null;
}

/** Is this address already in use anywhere the caller can see? See `isUniqueViolation`. */
export async function emailTaken(tx: Tx, email: string, exceptUserId?: string): Promise<boolean> {
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        sql`lower(${users.email}) = lower(${email})`,
        exceptUserId ? ne(users.id, exceptUserId) : undefined,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function insertUser(tx: Tx, input: typeof users.$inferInsert): Promise<User> {
  const [row] = await tx.insert(users).values(input).returning();
  return toUser(row);
}

export async function updateUserRow(
  tx: Tx,
  id: string,
  patch: Partial<typeof users.$inferInsert>,
): Promise<User> {
  const rows = await tx.update(users).set(patch).where(eq(users.id, id)).returning();
  if (rows.length !== 1) {
    throw new Error(
      `Updating user ${id} affected ${rows.length} rows; a row-level security policy is refusing it.`,
    );
  }
  return toUser(rows[0]);
}

/**
 * Has this person ever set a password?
 *
 * Reactivating someone who never finished their invite must put them back to INVITED, not to
 * ACTIVE — an ACTIVE account with no password hash could never sign in and would look like a
 * broken account rather than an un-accepted invitation.
 */
export async function hasPassword(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx
    .select({ set: sql<boolean>`${users.passwordHash} IS NOT NULL` })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return rows[0]?.set ?? false;
}

/** The Super Admin's Facility Admins list: every admin, with the facility they belong to. */
export async function listAdminRows(tx: Tx): Promise<AdminRow[]> {
  const rows = await tx
    .select({ user: users, facilityName: facilities.name, facilityActive: facilities.isActive })
    .from(users)
    .leftJoin(facilities, eq(facilities.id, users.facilityId))
    .where(eq(users.role, "FACILITY_ADMIN"))
    .orderBy(asc(facilities.name), asc(users.name));

  return rows.map((r) => ({
    user: toUser(r.user),
    // An em dash, matching the mock, for the case the check constraint makes impossible.
    facilityName: r.facilityName ?? "—",
    facilityActive: r.facilityActive ?? false,
  }));
}

/**
 * A facility's learner roster with per-learner progress counts (B3.5's screen).
 *
 * `lastActivityAt` is the newest activity event this learner is the actor of, which is how the
 * mock defines it. It is a weak signal — only a few kinds of event are recorded — and B4 gives
 * the roster a better one once progress is being written.
 */
export async function listLearnerRows(tx: Tx, facilityId: string): Promise<FacilityLearnerRow[]> {
  // Qualified and aliased for the reason spelled out in `listFacilityRows` above: an outer
  // column written as `${users.id}` renders bare and is captured by the subquery's own tables.
  const progressCount = (status: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED") => sql<number>`(
    SELECT count(*) FROM ${trainingAssignments} a
      JOIN ${learnerProgress} p ON p.user_id = a.user_id AND p.module_id = a.module_id
     WHERE a.user_id = ${users}.id AND p.status = ${status}
  )`;

  const rows = await tx
    .select({
      user: users,
      assigned: sql<number>`(
        SELECT count(*) FROM ${trainingAssignments} a WHERE a.user_id = ${users}.id
      )`,
      inProgress: progressCount("IN_PROGRESS"),
      completed: progressCount("COMPLETED"),
      lastActivityAt: sql<Date | null>`(
        SELECT max(e.created_at) FROM ${activityEvents} e WHERE e.actor_id = ${users}.id
      )`,
    })
    .from(users)
    .where(and(eq(users.facilityId, facilityId), eq(users.role, "LEARNER")))
    .orderBy(asc(users.name));

  return rows.map((r) => {
    const assigned = Number(r.assigned);
    const inProgress = Number(r.inProgress);
    const completed = Number(r.completed);
    return {
      user: toUser(r.user),
      assigned,
      // An assignment with no progress row yet is NOT_STARTED, so it is the remainder rather
      // than a count of its own — the mock reaches the same number from the other direction.
      notStarted: assigned - inProgress - completed,
      inProgress,
      completed,
      lastActivityAt: r.lastActivityAt ? new Date(r.lastActivityAt).toISOString() : null,
    };
  });
}

export { toUser, toFacility };
