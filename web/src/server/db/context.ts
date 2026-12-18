import "server-only";
import { sql } from "drizzle-orm";
import type { Role } from "@/lib/types";
import { db, type Db } from "./index";

/**
 * Running a query *as somebody* (B1.3, B2).
 *
 * Row-level security reads `app.user_id`, `app.role` and `app.facility_id` from the current
 * transaction. Every query the application makes must therefore run inside one of these
 * helpers — outside them the policies see NULL and return no rows at all, which is the
 * fail-closed behaviour chosen in B1.3.
 *
 * `set_config(key, value, true)` is the parameterised form of `SET LOCAL`. It matters that it
 * is parameterised: `SET LOCAL` takes a literal, so building one by string concatenation
 * would put a user id straight into SQL text. The `true` makes it local to the transaction,
 * so nothing survives into the next request that borrows this pooled connection.
 */

export interface RequestContext {
  userId: string;
  role: Role;
  /** Null for a Super Admin, who belongs to no facility. */
  facilityId: string | null;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Run `fn` with the caller's identity visible to the database's policies. */
export async function withRequestContext<T>(
  ctx: RequestContext,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      SELECT set_config('app.user_id', ${ctx.userId}, true),
             set_config('app.role', ${ctx.role}, true),
             set_config('app.facility_id', ${ctx.facilityId ?? ""}, true)
    `);
    return fn(tx);
  });
}

/**
 * Run `fn` in the **authentication context** — the one deliberate exception (B1.3).
 *
 * Signing in has to find a user by email before any session exists, so there is no facility to
 * scope by yet. This widens only the SELECT policies on `users`, `sessions` and `auth_tokens`,
 * and nothing else in the codebase may call it: keep its uses inside `repositories/auth.ts`
 * so `grep auth_context` finds all of them in one place.
 *
 * It is not a general-purpose escape hatch. Reaching for it elsewhere means a query is missing
 * its request context, and the answer is to supply one.
 *
 * ## `asUserId`, and why it is needed
 *
 * The auth context widens only the **SELECT** policies. Setting a password during an invite or
 * reset is an UPDATE on `users`, and under row-level security an UPDATE the policy disallows
 * does not fail — it quietly matches no rows. The reset appears to succeed and the password
 * never changes. (It did exactly that, once, before this was found.)
 *
 * Rather than widen the write policy, pass `asUserId`: the person has just proved they hold
 * the link, so they are the caller, and the ordinary "you may update your own row" rule
 * applies. The claim and the password change stay in one transaction.
 */
export async function withAuthContext<T>(
  fn: (tx: Tx) => Promise<T>,
  options: { asUserId?: string } = {},
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      SELECT set_config('app.auth_context', 'on', true),
             set_config('app.user_id', ${options.asUserId ?? ""}, true)
    `);
    return fn(tx);
  });
}

/**
 * Run `fn` as **nobody at all** (B6.3) — the third and last context.
 *
 * The public demo-request form is reachable by anyone, so there is no identity to set. That is
 * not a gap being papered over: it is the request's actual nature, and the policies already
 * account for it. `leads_insert` is `WITH CHECK (true)` and `activity_events_insert` permits a
 * row with `facility_id IS NULL`, both written in B1.3 — so a stranger can file an enquiry and
 * the feed can record it, and nothing else in the schema opens up by one millimetre.
 *
 * It is named for what it is rather than passed off as a plain `db.transaction` in a service,
 * so that `grep withoutIdentity` lists every place the application talks to the database with
 * no caller — which should be exactly one, and is worth noticing if it ever becomes two.
 *
 * **Reads here see almost nothing**, by design: every SELECT policy tests an identity this
 * transaction does not have. A query that comes back empty inside here is not a bug to work
 * around by widening a policy; it is the policy working.
 */
export async function withoutIdentity<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  // Nothing is set: no user id, no role, no facility, and deliberately not the auth context,
  // which B1.3 reserves for signing in. The policies see NULL and fail closed.
  return db.transaction(async (tx) => fn(tx));
}

export type { Tx };
