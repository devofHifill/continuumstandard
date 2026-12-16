import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { authTokenPurposeEnum, roleEnum, userStatusEnum } from "./enums";

/**
 * Facilities, people, sessions and invite/reset tokens (B1.1).
 *
 * The facility is the **tenant boundary**: a Facility Admin and a learner belong to exactly
 * one, and no query may cross it (BD5). Row-level security is added in migration 0001.
 */

export const facilities = pgTable(
  "facilities",
  {
    id: text().primaryKey(),
    name: text().notNull(),
    contactName: text().notNull(),
    contactEmail: text().notNull(),
    phone: text(),
    /** Switching a facility off ends its users' sessions (handover §3). */
    isActive: boolean().notNull().default(true),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("facilities_active_name_idx").on(t.isActive, t.name)],
);

export const users = pgTable(
  "users",
  {
    id: text().primaryKey(),
    role: roleEnum().notNull(),
    /**
     * Null **only** for a Super Admin, who belongs to no facility — enforced by the check
     * constraint below rather than left to the application (handover §4).
     */
    facilityId: text().references(() => facilities.id, { onDelete: "restrict" }),
    name: text().notNull(),
    email: text().notNull(),
    jobTitle: text(),
    status: userStatusEnum().notNull().default("INVITED"),
    /**
     * argon2id hash (BD4). Null until an invited user sets a password, which is why an
     * INVITED account cannot sign in.
     */
    passwordHash: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    /**
     * Email is unique **case-insensitively and platform-wide** (handover §4). A plain unique
     * constraint would let "Ana@x.com" and "ana@x.com" both exist and both try to sign in,
     * so the index is on the lower-cased value.
     */
    uniqueIndex("users_email_lower_unique").on(sql`lower(${t.email})`),
    /** The facility roster, filtered by status — the Facility Admin's main screen (F4.2). */
    index("users_facility_status_idx").on(t.facilityId, t.status),
    /**
     * Lets child tables carry a denormalised facility_id that Postgres itself keeps honest,
     * through a composite foreign key. See `learning.ts`.
     */
    unique("users_id_facility_unique").on(t.id, t.facilityId),
    check(
      "users_super_admin_has_no_facility",
      sql`(${t.role} = 'SUPER_ADMIN' AND ${t.facilityId} IS NULL)
          OR (${t.role} <> 'SUPER_ADMIN' AND ${t.facilityId} IS NOT NULL)`,
    ),
  ],
);

/**
 * Sessions (BD4). The browser holds an opaque random token in an httpOnly cookie; the
 * database stores only its hash, so a leaked database backup cannot be used to sign in.
 * Deleting the row signs the user out instantly — the reason we chose sessions over JWTs.
 */
export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    /** "Sign out everywhere", and revoking on deactivation or password change (B2.3). */
    index("sessions_user_idx").on(t.userId),
    index("sessions_expires_idx").on(t.expiresAt),
  ],
);

/**
 * Single-use links for setting a password: an invite (7 days) or a reset (1 hour).
 * Stored hashed for the same reason as sessions; `usedAt` makes reuse detectable rather
 * than merely unlikely.
 */
export const authTokens = pgTable(
  "auth_tokens",
  {
    tokenHash: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: authTokenPurposeEnum().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index("auth_tokens_user_purpose_idx").on(t.userId, t.purpose)],
);
