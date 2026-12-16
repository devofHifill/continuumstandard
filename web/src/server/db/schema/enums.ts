import { pgEnum } from "drizzle-orm/pg-core";

/**
 * Enumerated values, as **Postgres enum types** rather than free text (B1.2).
 *
 * The database then refuses a status the application never meant to allow, which is the
 * point of this phase: the integrity rules in the mock become rules the database enforces.
 * Adding a value later is an explicit migration (`ALTER TYPE ... ADD VALUE`) — a cost worth
 * paying for a column whose set of values is part of the domain.
 *
 * Every list here mirrors `src/lib/types.ts`; they must not drift apart.
 */

export const roleEnum = pgEnum("role", ["SUPER_ADMIN", "FACILITY_ADMIN", "LEARNER"]);

export const userStatusEnum = pgEnum("user_status", ["INVITED", "ACTIVE", "DEACTIVATED"]);

export const moduleStatusEnum = pgEnum("module_status", ["DRAFT", "ACTIVE", "DISABLED"]);

export const progressStatusEnum = pgEnum("progress_status", [
  "NOT_STARTED",
  "IN_PROGRESS",
  "COMPLETED",
]);

/** Invite links live 7 days, reset links 1 hour (handover §3). */
export const authTokenPurposeEnum = pgEnum("auth_token_purpose", ["INVITE", "RESET"]);

export const activityTypeEnum = pgEnum("activity_type", [
  "LEAD_RECEIVED",
  "FACILITY_CREATED",
  "FACILITY_DEACTIVATED",
  "FACILITY_REACTIVATED",
  "CONTENT_UPDATED",
  "MODULE_STATUS_CHANGED",
  "USER_CREATED",
  "USER_DEACTIVATED",
  "USER_REACTIVATED",
  "INVITE_SENT",
  "MODULE_ASSIGNED",
  "MODULE_STARTED",
  "MODULE_COMPLETED",
  "ASSESSMENT_SUBMITTED",
]);
