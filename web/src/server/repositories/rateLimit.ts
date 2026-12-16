import "server-only";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { db } from "../db";
import { ID_PREFIXES, newId } from "../db/ids";
import { rateLimitAttempts } from "../db/schema";

/**
 * Rate limiting (B2.6, BD13).
 *
 * Public endpoints are the attack surface: sign-in, password reset, link redemption and the
 * demo-request form. Each gets a limit on how many attempts one identifier may make in a
 * window, counted honestly over a sliding window (see `schema/security.ts` for why not a
 * counter).
 *
 * Buckets are hashed so the table never becomes a record of who tried to sign in from where.
 */

export interface RateLimitRule {
  /** How many attempts are allowed in the window. */
  limit: number;
  windowMs: number;
}

/**
 * The limits themselves. Generous enough that a person mistyping a password twice is never
 * caught, tight enough that guessing is hopeless.
 */
export const RATE_LIMITS = {
  /** Per email address: 10 sign-in attempts in 15 minutes. */
  login: { limit: 10, windowMs: 15 * 60 * 1000 },
  /** Per IP address, so one host cannot work through a list of emails. */
  loginByIp: { limit: 50, windowMs: 15 * 60 * 1000 },
  /** Reset emails are sent to someone who did not ask for them, so keep this low. */
  passwordReset: { limit: 5, windowMs: 60 * 60 * 1000 },
  /** Guessing a 256-bit token is hopeless anyway; this stops the noise. */
  tokenCheck: { limit: 30, windowMs: 15 * 60 * 1000 },
  /** The public demo form. */
  demoRequest: { limit: 5, windowMs: 60 * 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitAction = keyof typeof RATE_LIMITS;

function bucketFor(action: RateLimitAction, identifier: string): string {
  return createHash("sha256").update(`${action}:${identifier.toLowerCase()}`).digest("hex");
}

export interface RateLimitResult {
  allowed: boolean;
  /** How many attempts remain in the current window. */
  remaining: number;
  /** When the caller may try again, if they are blocked. */
  retryAfterMs: number;
}

/**
 * Record an attempt and say whether it is allowed.
 *
 * Counts first, then records, so the limit is "N attempts" rather than "N−1". Pruning happens
 * on the same call: rows older than the window are of no further use to anyone.
 *
 * Not transactional with the action it guards. Two simultaneous requests can both see the
 * same count and both be allowed, so the real limit is "N, give or take the concurrency".
 * For slowing down guessing that is entirely adequate; it is not a quota system.
 */
export async function recordAttempt(
  action: RateLimitAction,
  identifier: string,
): Promise<RateLimitResult> {
  const rule: RateLimitRule = RATE_LIMITS[action];
  const bucket = bucketFor(action, identifier);
  const windowStart = new Date(Date.now() - rule.windowMs);

  await db.delete(rateLimitAttempts).where(
    and(eq(rateLimitAttempts.bucket, bucket), lt(rateLimitAttempts.createdAt, windowStart)),
  );

  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      oldest: sql<Date | null>`min(${rateLimitAttempts.createdAt})`,
    })
    .from(rateLimitAttempts)
    .where(and(eq(rateLimitAttempts.bucket, bucket), gt(rateLimitAttempts.createdAt, windowStart)));

  const used = row?.count ?? 0;
  if (used >= rule.limit) {
    const oldest = row?.oldest ? new Date(row.oldest).getTime() : Date.now();
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs: Math.max(0, oldest + rule.windowMs - Date.now()),
    };
  }

  await db.insert(rateLimitAttempts).values({ id: newId(ID_PREFIXES.rateLimit), bucket });

  return { allowed: true, remaining: rule.limit - used - 1, retryAfterMs: 0 };
}

/** Clear a bucket after a success, so a legitimate user is never punished for a typo. */
export async function clearAttempts(action: RateLimitAction, identifier: string): Promise<void> {
  await db.delete(rateLimitAttempts).where(eq(rateLimitAttempts.bucket, bucketFor(action, identifier)));
}
