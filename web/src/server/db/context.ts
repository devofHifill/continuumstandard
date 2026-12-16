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

export type { Tx };
