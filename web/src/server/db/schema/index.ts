/**
 * The database schema (B1.1), grouped by what it describes:
 *
 * | File | Tables | Facility-owned? |
 * |---|---|---|
 * | `accounts.ts` | facilities, users, sessions, auth_tokens | users are |
 * | `content.ts` | modules, videos, checkpoints + options, assessments, questions + answers | no — platform-wide |
 * | `learning.ts` | assignments, progress, checkpoint responses, attempts + answers | yes, all of them |
 * | `platform.ts` | leads, activity_events | no |
 * | `security.ts` | rate_limit_attempts | no — holds only hashed buckets |
 *
 * Imports point one way only — `learning` depends on `accounts` and `content`, never the
 * reverse — so there are no circular references to untangle.
 *
 * Row-level security is **not** declared here. The policies, and the helper functions they
 * call, live in the hand-written migration `0001_row_level_security.sql`; see
 * `src/server/db/README.md` for why and what that means for `drizzle-kit`.
 */
export * from "./enums";
export * from "./accounts";
export * from "./content";
export * from "./learning";
export * from "./platform";
export * from "./security";
