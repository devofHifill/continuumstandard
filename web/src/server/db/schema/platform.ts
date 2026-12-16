import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { facilities, users } from "./accounts";
import { activityTypeEnum } from "./enums";

/**
 * Platform-level records the Super Admin sees (B1.1): demo requests from the public site,
 * and a light activity feed.
 *
 * Neither is in scope §8; both were added during the frontend phase (D9, F5.8).
 */

/**
 * A demo request from the public website. Written by an endpoint with **no session**
 * (B6.3), so it is rate-limited and bot-protected rather than authorised — and it is the
 * one table a stranger can cause a row in.
 *
 * It holds personal data (a name, an email, a phone number) with no facility to scope it to,
 * so only a Super Admin may read it. Retention is still to be decided (B6.6).
 */
export const leads = pgTable(
  "leads",
  {
    id: text().primaryKey(),
    name: text().notNull(),
    email: text().notNull(),
    organization: text().notNull(),
    role: text(),
    phone: text(),
    /** How many facilities they run, as the website's form offers it ("1", "2–5", …). */
    facilities: text(),
    message: text(),
    /** Which page the request came from, e.g. "homepage" or "contact". */
    source: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("leads_created_idx").on(t.createdAt)],
);

/**
 * Audit-lite: a readable line per notable action (scope §6.2, "audit … where practical").
 *
 * Both references are **set null on delete** rather than restrict. An activity feed must
 * outlive the things it describes — losing the actor's name is acceptable, losing the record
 * that something happened is not. The `message` is written at the time and stays readable.
 */
export const activityEvents = pgTable(
  "activity_events",
  {
    id: text().primaryKey(),
    type: activityTypeEnum().notNull(),
    actorId: text().references(() => users.id, { onDelete: "set null" }),
    /** Null for platform-level events such as a lead arriving. */
    facilityId: text().references(() => facilities.id, { onDelete: "set null" }),
    message: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    /** The feed itself, and the same feed filtered to one facility (F5.8). */
    index("activity_events_created_idx").on(t.createdAt),
    index("activity_events_facility_created_idx").on(t.facilityId, t.createdAt),
    index("activity_events_type_idx").on(t.type),
  ],
);
