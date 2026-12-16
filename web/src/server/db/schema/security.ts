import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Rate limiting (B2.6, BD13).
 *
 * One row per attempt, counted over a sliding window, rather than a counter per key. A
 * counter is cheaper but has a known hole: two bursts either side of a window boundary let
 * through twice the limit. Login attempts are low-volume enough that honest counting costs
 * nothing, and old rows are pruned on each write.
 *
 * Postgres rather than a separate service: it is already here, it survives a restart, and it
 * is shared across serverless instances, which an in-process Map is not (BD13 names Upstash
 * as an option if this ever needs to scale).
 *
 * `bucket` is **hashed**, never a raw email or IP address. The table would otherwise become a
 * log of who tried to sign in from where — personal data we have no reason to keep (B6.6).
 */
export const rateLimitAttempts = pgTable(
  "rate_limit_attempts",
  {
    id: text().primaryKey(),
    /** sha256 of "<action>:<identifier>", e.g. login by email, or password reset by IP. */
    bucket: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rate_limit_attempts_bucket_created_idx").on(t.bucket, t.createdAt)],
);
