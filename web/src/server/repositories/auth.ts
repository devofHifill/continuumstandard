import "server-only";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { AuthTokenPurpose } from "@/lib/data/service";
import { db } from "../db";
import { withAuthContext, type Tx } from "../db/context";
import { authTokens, facilities, sessions, users } from "../db/schema";

/**
 * Data access for signing in (B2.2–B2.4).
 *
 * **This is the only file that may use `withAuthContext`.** Everything here runs before a
 * session exists, so there is no facility to scope by; every other repository takes the
 * caller's scope and is governed by row-level security normally. Keeping the exception in one
 * file means `grep auth_context` lists every use of it.
 */

export interface AccountRow {
  id: string;
  role: (typeof users.$inferSelect)["role"];
  facilityId: string | null;
  name: string;
  email: string;
  status: (typeof users.$inferSelect)["status"];
  passwordHash: string | null;
  facilityIsActive: boolean | null;
}

/**
 * Find an account by email, case-insensitively, together with whether its facility is still
 * switched on — login has to refuse both a deactivated person and an active person in a
 * deactivated facility (handover §2).
 */
export async function findAccountByEmail(email: string): Promise<AccountRow | null> {
  return withAuthContext(async (tx) => {
    const rows = await tx
      .select({
        id: users.id,
        role: users.role,
        facilityId: users.facilityId,
        name: users.name,
        email: users.email,
        status: users.status,
        passwordHash: users.passwordHash,
        facilityIsActive: facilities.isActive,
      })
      .from(users)
      .leftJoin(facilities, eq(facilities.id, users.facilityId))
      .where(sql`lower(${users.email}) = lower(${email})`)
      .limit(1);
    return rows[0] ?? null;
  });
}

export async function findAccountById(userId: string): Promise<AccountRow | null> {
  return withAuthContext(async (tx) => {
    const rows = await tx
      .select({
        id: users.id,
        role: users.role,
        facilityId: users.facilityId,
        name: users.name,
        email: users.email,
        status: users.status,
        passwordHash: users.passwordHash,
        facilityIsActive: facilities.isActive,
      })
      .from(users)
      .leftJoin(facilities, eq(facilities.id, users.facilityId))
      .where(eq(users.id, userId))
      .limit(1);
    return rows[0] ?? null;
  });
}

// ── sessions ──────────────────────────────────────────────────────────────────

export async function createSession(input: {
  tokenHash: string;
  userId: string;
  expiresAt: Date;
}): Promise<void> {
  await withAuthContext(async (tx) => {
    await tx.insert(sessions).values(input);
  });
}

export interface SessionRow {
  tokenHash: string;
  userId: string;
  expiresAt: Date;
  lastSeenAt: Date;
}

export async function findSession(tokenHash: string): Promise<SessionRow | null> {
  return withAuthContext(async (tx) => {
    const rows = await tx
      .select({
        tokenHash: sessions.tokenHash,
        userId: sessions.userId,
        expiresAt: sessions.expiresAt,
        lastSeenAt: sessions.lastSeenAt,
      })
      .from(sessions)
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);
    return rows[0] ?? null;
  });
}

/** Slide the expiry forward. Called at most hourly per session, not on every request. */
export async function touchSession(tokenHash: string, expiresAt: Date): Promise<void> {
  await withAuthContext(async (tx) => {
    await tx
      .update(sessions)
      .set({ lastSeenAt: new Date(), expiresAt })
      .where(eq(sessions.tokenHash, tokenHash));
  });
}

export async function deleteSession(tokenHash: string): Promise<void> {
  await withAuthContext(async (tx) => {
    await tx.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  });
}

/**
 * End every session a person has (B2.3).
 *
 * Called when an account is deactivated, when its facility is switched off, and when the
 * password changes. "Deactivate a learner and they are out *now*" is the reason we chose
 * database sessions over JWTs in the first place (BD4).
 */
export async function deleteSessionsForUser(userId: string, tx?: Tx): Promise<number> {
  const run = async (t: Tx) => {
    const deleted = await t.delete(sessions).where(eq(sessions.userId, userId)).returning({
      tokenHash: sessions.tokenHash,
    });
    return deleted.length;
  };
  return tx ? run(tx) : withAuthContext(run);
}

/** Housekeeping: expired rows are dead weight and a small liability. */
export async function deleteExpiredSessions(): Promise<number> {
  const deleted = await db
    .delete(sessions)
    .where(lt(sessions.expiresAt, new Date()))
    .returning({ tokenHash: sessions.tokenHash });
  return deleted.length;
}

// ── invite and reset tokens ───────────────────────────────────────────────────

export async function createAuthToken(input: {
  tokenHash: string;
  userId: string;
  purpose: AuthTokenPurpose;
  expiresAt: Date;
}): Promise<void> {
  await withAuthContext(async (tx) => {
    await tx.insert(authTokens).values(input);
  });
}

export interface AuthTokenRow {
  tokenHash: string;
  userId: string;
  purpose: AuthTokenPurpose;
  expiresAt: Date;
  usedAt: Date | null;
  userName: string;
  userEmail: string;
  userStatus: (typeof users.$inferSelect)["status"];
}

/**
 * Look up a link. Returns the row whether or not it is still usable — the *service* decides,
 * so that unknown, used and expired can all produce the same message (handover §2).
 */
export async function findAuthToken(tokenHash: string): Promise<AuthTokenRow | null> {
  return withAuthContext(async (tx) => {
    const rows = await tx
      .select({
        tokenHash: authTokens.tokenHash,
        userId: authTokens.userId,
        purpose: authTokens.purpose,
        expiresAt: authTokens.expiresAt,
        usedAt: authTokens.usedAt,
        userName: users.name,
        userEmail: users.email,
        userStatus: users.status,
      })
      .from(authTokens)
      .innerJoin(users, eq(users.id, authTokens.userId))
      .where(eq(authTokens.tokenHash, tokenHash))
      .limit(1);
    return rows[0] ?? null;
  });
}

/**
 * Spend a link and set the password, in one transaction (B2.4).
 *
 * The `usedAt IS NULL` in the WHERE clause is what makes it single-use under concurrency:
 * two simultaneous submissions both try to claim the row and exactly one updates it. Checking
 * first and updating after would let both through.
 *
 * Returns false if the link had already been spent.
 */
export async function consumeAuthToken(input: {
  tokenHash: string;
  userId: string;
  passwordHash: string;
  activate: boolean;
}): Promise<boolean> {
  return withAuthContext(async (tx) => {
    const claimed = await tx
      .update(authTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(authTokens.tokenHash, input.tokenHash), isNull(authTokens.usedAt)))
      .returning({ tokenHash: authTokens.tokenHash });

    if (claimed.length === 0) return false;

    const updated = await tx
      .update(users)
      .set({
        passwordHash: input.passwordHash,
        ...(input.activate ? { status: "ACTIVE" as const } : {}),
      })
      .where(eq(users.id, input.userId))
      .returning({ id: users.id });

    // Assert, don't assume. Under row-level security a write the policy disallows affects
    // zero rows without raising anything, so "it ran" is not "it happened". Throwing rolls
    // the transaction back, leaving the link unspent rather than spent-but-ineffective.
    if (updated.length !== 1) {
      throw new Error(
        `Setting the password for ${input.userId} affected ${updated.length} rows. ` +
          "A row-level security policy is refusing the update.",
      );
    }

    // A password change ends every existing session (B2.3) — including, deliberately, any
    // session an attacker opened with the old password.
    await deleteSessionsForUser(input.userId, tx);

    // Any other outstanding link for this person is now stale.
    await tx
      .update(authTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(authTokens.userId, input.userId), isNull(authTokens.usedAt)));

    return true;
  }, { asUserId: input.userId });
}

/** Invalidate outstanding links, e.g. when a new reset is requested. */
export async function expireAuthTokens(userId: string, purpose: AuthTokenPurpose): Promise<void> {
  await withAuthContext(async (tx) => {
    await tx
      .update(authTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(authTokens.userId, userId),
          eq(authTokens.purpose, purpose),
          isNull(authTokens.usedAt),
        ),
      );
  });
}

/** Used by `changePassword`, which already knows who the caller is. */
export async function setPassword(userId: string, passwordHash: string): Promise<void> {
  await withAuthContext(
    async (tx) => {
      const updated = await tx
        .update(users)
        .set({ passwordHash })
        .where(eq(users.id, userId))
        .returning({ id: users.id });
      if (updated.length !== 1) {
        throw new Error(
          `Setting the password for ${userId} affected ${updated.length} rows. ` +
            "A row-level security policy is refusing the update.",
        );
      }
      await deleteSessionsForUser(userId, tx);
    },
    { asUserId: userId },
  );
}

/** Expired or already-used links are worth clearing out periodically. */
export async function deleteDeadAuthTokens(): Promise<number> {
  const deleted = await db
    .delete(authTokens)
    .where(or(lt(authTokens.expiresAt, new Date()), sql`${authTokens.usedAt} IS NOT NULL`))
    .returning({ tokenHash: authTokens.tokenHash });
  return deleted.length;
}

/**
 * Issue a fresh invite or reset link **inside the caller's transaction** (B3.4, B3.5).
 *
 * The functions above each open their own transaction in the authentication context, which is
 * right for signing in — there is no session yet, so there is nothing to join. Administration
 * is the opposite case: adding a learner writes the account, its invite link and the activity
 * line, and either all three happen or none do. Opening a second transaction here would take a
 * second pooled connection that cannot see the uncommitted account, and would block on its
 * foreign key until something timed out.
 *
 * So this one takes the transaction it is given and runs under the caller's own context. The
 * policies in migration 0003 decide whether that caller may do it: a Super Admin may issue
 * either kind, a Facility Admin only an INVITE for a learner of their own.
 *
 * Replacing the previous unused link of the same purpose is part of the same statement pair,
 * because "resend the invite" must stop the old email from working (handover §3).
 */
export async function issueTokenInTx(
  tx: Tx,
  input: { tokenHash: string; userId: string; purpose: AuthTokenPurpose; expiresAt: Date },
): Promise<void> {
  await tx
    .update(authTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(authTokens.userId, input.userId),
        eq(authTokens.purpose, input.purpose),
        isNull(authTokens.usedAt),
      ),
    );
  await tx.insert(authTokens).values(input);
}
