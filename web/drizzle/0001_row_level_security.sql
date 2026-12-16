-- Row-level security (BACKEND_PLAN B1.3, decision BD5).
--
-- The second of the two locks on tenant isolation. The first is in application code: every
-- repository function takes the caller's scope and filters by it. This one is the database
-- refusing to hand over another facility's rows even if that code has a bug.
--
-- HOW THE DATABASE KNOWS WHO IS ASKING
-- There is one pooled connection shared by many requests, so the caller cannot be the
-- database user. Instead each request opens a transaction and sets three local settings:
--
--   SET LOCAL app.user_id     = 'usr-h-l1';
--   SET LOCAL app.role        = 'LEARNER';
--   SET LOCAL app.facility_id = 'fac-harbor';
--
-- SET LOCAL ends with the transaction, so no setting can leak into the next request that
-- borrows the same connection. The policies below read them through helper functions.
--
-- FAIL-CLOSED
-- current_setting(..., true) returns NULL when nothing was set, and every policy compares
-- against it, so a query with no context returns NO rows rather than all of them. Forgetting
-- to set the context is a visible bug, never a silent data leak.
--
-- WHY "ENABLE" AND NOT "FORCE"
-- Postgres exempts a table's owner from its policies unless FORCE is used. That exemption is
-- deliberate here: migrations and the seed script connect as the owner and must see
-- everything, while the application connects as `continuum_app`, which owns nothing and is
-- therefore fully subject to these policies. Adding FORCE would break the seed.

CREATE SCHEMA IF NOT EXISTS app;
--> statement-breakpoint

-- Who is asking, as set by the current transaction. STABLE, not IMMUTABLE: the value is
-- fixed within a statement but differs between transactions, which is what lets the planner
-- cache a plan while still reading the right value.
CREATE OR REPLACE FUNCTION app.current_user_id() RETURNS text
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '') $$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.current_role_name() RETURNS text
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.role', true), '') $$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.current_facility_id() RETURNS text
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.facility_id', true), '') $$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.is_super_admin() RETURNS boolean
  LANGUAGE sql STABLE AS $$ SELECT app.current_role_name() = 'SUPER_ADMIN' $$;
--> statement-breakpoint

-- The one deliberate escape hatch. Signing in has to read `users` BEFORE a session exists,
-- so there is no facility to scope by yet. The authentication code — and nothing else —
-- opens its transaction with `SET LOCAL app.auth_context = 'on'`, which widens only the
-- SELECT policies on users, sessions and auth_tokens. Grep for `auth_context` to audit
-- every place that uses it.
CREATE OR REPLACE FUNCTION app.in_auth_context() RETURNS boolean
  LANGUAGE sql STABLE AS $$ SELECT current_setting('app.auth_context', true) = 'on' $$;
--> statement-breakpoint

-- A caller may see a facility-owned row when they are a Super Admin, or when the row's
-- facility is their own. Learner-level narrowing ("only your own progress") stays in the
-- repository layer: it is an authorisation rule, not a tenancy rule.
CREATE OR REPLACE FUNCTION app.can_see_facility(row_facility_id text) RETURNS boolean
  LANGUAGE sql STABLE AS $$
    SELECT app.is_super_admin()
        OR (app.current_facility_id() IS NOT NULL
            AND row_facility_id = app.current_facility_id())
  $$;
--> statement-breakpoint

-- ── facilities ────────────────────────────────────────────────────────────────
-- A Facility Admin may read their own facility (its name appears all over the UI);
-- creating and deactivating facilities is the Super Admin's alone.
ALTER TABLE "facilities" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "facilities_select" ON "facilities" FOR SELECT
  USING (app.is_super_admin() OR id = app.current_facility_id() OR app.in_auth_context());
--> statement-breakpoint
CREATE POLICY "facilities_write" ON "facilities" FOR ALL
  USING (app.is_super_admin()) WITH CHECK (app.is_super_admin());
--> statement-breakpoint

-- ── users ─────────────────────────────────────────────────────────────────────
-- Super Admin rows have facility_id NULL and are visible only to a Super Admin — and to
-- that Super Admin themselves, so the profile page works.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "users_select" ON "users" FOR SELECT
  USING (
    app.in_auth_context()
    OR id = app.current_user_id()
    OR app.is_super_admin()
    OR (facility_id IS NOT NULL AND facility_id = app.current_facility_id())
  );
--> statement-breakpoint
-- A Facility Admin may add and edit people in their own facility; a Super Admin anyone.
-- WITH CHECK is as important as USING: without it an admin could move a learner into
-- another facility by updating the row they are allowed to see.
CREATE POLICY "users_insert" ON "users" FOR INSERT
  WITH CHECK (app.is_super_admin() OR facility_id = app.current_facility_id());
--> statement-breakpoint
CREATE POLICY "users_update" ON "users" FOR UPDATE
  USING (
    app.is_super_admin()
    OR id = app.current_user_id()
    OR (facility_id IS NOT NULL AND facility_id = app.current_facility_id())
  )
  WITH CHECK (
    app.is_super_admin()
    OR id = app.current_user_id()
    OR (facility_id IS NOT NULL AND facility_id = app.current_facility_id())
  );
--> statement-breakpoint
CREATE POLICY "users_delete" ON "users" FOR DELETE USING (app.is_super_admin());
--> statement-breakpoint

-- ── sessions and auth tokens ──────────────────────────────────────────────────
-- Touched only by the authentication code, which supplies the auth context; a user may also
-- see and end their own sessions ("sign out everywhere").
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sessions_all" ON "sessions" FOR ALL
  USING (app.in_auth_context() OR user_id = app.current_user_id())
  WITH CHECK (app.in_auth_context() OR user_id = app.current_user_id());
--> statement-breakpoint
ALTER TABLE "auth_tokens" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "auth_tokens_all" ON "auth_tokens" FOR ALL
  USING (app.in_auth_context() OR app.is_super_admin())
  WITH CHECK (app.in_auth_context() OR app.is_super_admin());
--> statement-breakpoint

-- ── the facility-owned learning tables ────────────────────────────────────────
-- Each carries facility_id, kept honest by a composite foreign key to users(id, facility_id),
-- so this one condition is both fast and trustworthy.
ALTER TABLE "training_assignments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "training_assignments_all" ON "training_assignments" FOR ALL
  USING (app.can_see_facility(facility_id)) WITH CHECK (app.can_see_facility(facility_id));
--> statement-breakpoint
ALTER TABLE "learner_progress" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "learner_progress_all" ON "learner_progress" FOR ALL
  USING (app.can_see_facility(facility_id)) WITH CHECK (app.can_see_facility(facility_id));
--> statement-breakpoint
ALTER TABLE "checkpoint_responses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "checkpoint_responses_all" ON "checkpoint_responses" FOR ALL
  USING (app.can_see_facility(facility_id)) WITH CHECK (app.can_see_facility(facility_id));
--> statement-breakpoint
ALTER TABLE "assessment_attempts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "assessment_attempts_all" ON "assessment_attempts" FOR ALL
  USING (app.can_see_facility(facility_id)) WITH CHECK (app.can_see_facility(facility_id));
--> statement-breakpoint

-- attempt_answers has no facility_id of its own — it hangs off an attempt, so it inherits
-- that attempt's facility. Written out in full rather than relying on the policy above
-- applying to the sub-select, because a reader should not have to work that out.
ALTER TABLE "attempt_answers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "attempt_answers_all" ON "attempt_answers" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "assessment_attempts" a
      WHERE a.id = "attempt_answers".attempt_id AND app.can_see_facility(a.facility_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM "assessment_attempts" a
      WHERE a.id = "attempt_answers".attempt_id AND app.can_see_facility(a.facility_id)
    )
  );
--> statement-breakpoint

-- ── platform tables ───────────────────────────────────────────────────────────
-- Leads are the one table a stranger can cause a row in: the public demo form posts with no
-- session at all, so INSERT is open and SELECT is Super Admin only. Rate limiting and bot
-- protection guard the endpoint (BD13, B6.3) — they are not RLS's job.
ALTER TABLE "leads" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "leads_insert" ON "leads" FOR INSERT WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "leads_select" ON "leads" FOR SELECT USING (app.is_super_admin());
--> statement-breakpoint
CREATE POLICY "leads_delete" ON "leads" FOR DELETE USING (app.is_super_admin());
--> statement-breakpoint

-- Platform-wide events (facility_id NULL) are the Super Admin's; a facility's own events are
-- visible to that facility. Events are written by the server, never by a user directly.
ALTER TABLE "activity_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "activity_events_select" ON "activity_events" FOR SELECT
  USING (
    app.is_super_admin()
    OR (facility_id IS NOT NULL AND facility_id = app.current_facility_id())
  );
--> statement-breakpoint
CREATE POLICY "activity_events_insert" ON "activity_events" FOR INSERT
  WITH CHECK (
    app.is_super_admin()
    OR facility_id IS NULL
    OR facility_id = app.current_facility_id()
  );
--> statement-breakpoint

-- ── training content: deliberately NOT under RLS ──────────────────────────────
-- Modules, videos, checkpoints, options, assessments, questions and answer options belong to
-- the platform, not to any facility, so there is no tenant condition to express. Who may see
-- a module is decided by assignments; who may edit one is decided by role (D12).
--
-- In particular `answer_options.is_correct` — the answer key — is NOT protected here. Whether
-- a learner may see it depends on whether they have passed that assessment, and the server's
-- own scoring query needs it regardless, so no policy can express the rule. It stays an API
-- rule: the key is never selected into a response before a pass (handover §3, B4.6).

-- ── privileges for the application role ───────────────────────────────────────
-- continuum_app may read and write rows, and nothing else: no DDL, no ownership, and so no
-- exemption from the policies above.
GRANT USAGE ON SCHEMA public TO continuum_app;
--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO continuum_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO continuum_app;
--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO continuum_app;
--> statement-breakpoint
-- Tables and functions added by later migrations get the same grants automatically, so a new
-- table is never silently unreadable — or silently ungoverned.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO continuum_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT EXECUTE ON FUNCTIONS TO continuum_app;
