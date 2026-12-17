-- What administering accounts needs that B1.3 did not foresee (BACKEND_PLAN B3.4, B3.5).
--
-- Migration 0001 wrote the policies B2 needed: signing in, resetting a password, spending a
-- link. All of those run in the authentication context, so `auth_tokens` and `sessions` were
-- closed to everyone else. B3 is the first code to touch those tables **as an administrator**,
-- and two ordinary operations were refused:
--
--   * adding a learner — the account and its invite link are written in one transaction, as a
--     Facility Admin, and the token insert violated `auth_tokens_all`;
--   * deactivating a learner — ending their sessions is part of the same transaction, and
--     `sessions_all` only lets a person delete their own.
--
-- WHY THE POLICIES CHANGE RATHER THAN THE CODE
-- The alternative was a second transaction in the authentication context. Rejected twice
-- over: it would turn `auth_context` into a general-purpose escape hatch, which 0001 says it
-- is not and `grep auth_context` is meant to disprove, and a crash between the two
-- transactions would leave a learner with no way in, or signed in after being deactivated.
-- Inviting and deactivating your own learner are legitimate acts for a Facility Admin, so the
-- database should say so rather than be worked around.
--
-- WHAT IS NOT WIDENED
-- Only a Facility Admin, only over a LEARNER, only in their own facility, and for tokens only
-- the INVITE purpose. RESET links stay Super-Admin-and-auth-context: "reset access" is a
-- Super Admin operation (B3.4), and an admin who could mint reset links for people they can
-- see would be able to take an account over rather than merely invite one. Reading or
-- altering someone else's session is still impossible; only deleting one is allowed, which is
-- what signing a person out *is*.

CREATE OR REPLACE FUNCTION app.manages_learner(target_user_id text) RETURNS boolean
  LANGUAGE sql STABLE AS $$
    SELECT app.current_role_name() = 'FACILITY_ADMIN'
       AND app.current_facility_id() IS NOT NULL
       AND EXISTS (
             SELECT 1 FROM "users" u
             WHERE u.id = target_user_id
               AND u.role = 'LEARNER'
               AND u.facility_id = app.current_facility_id()
           )
  $$;
--> statement-breakpoint

-- The EXISTS reads `users`, which has its own policies, and this function runs as the invoker
-- rather than as its definer. Deliberate: the lookup is already confined to what the caller
-- may see, so it cannot be used to probe for people in another facility. A learner added
-- earlier in the same transaction is visible to it, which is what makes the single-transaction
-- "create account, then invite it" work.

-- ── auth_tokens ───────────────────────────────────────────────────────────────
DROP POLICY "auth_tokens_all" ON "auth_tokens";
--> statement-breakpoint

-- SELECT is widened on the same terms as INSERT, and that is not decoration. An UPDATE has to
-- *find* its rows, so the SELECT policies decide what its WHERE clause can match: with SELECT
-- closed, issuing a fresh invite (which marks the previous one used) reported **UPDATE 0**
-- while the UPDATE policy plainly allowed it, and `INSERT ... RETURNING` — which Drizzle emits
-- for every `.returning()` — raised outright. Same quiet failure mode B2 found, from the other
-- direction. What this exposes is the *hash* of an invite token for the admin's own learner:
-- not a credential, not reversible into one, and they can issue a fresh link in any case.
CREATE POLICY "auth_tokens_select" ON "auth_tokens" FOR SELECT
  USING (
    app.in_auth_context()
    OR app.is_super_admin()
    OR (purpose = 'INVITE' AND app.manages_learner(user_id))
  );
--> statement-breakpoint

CREATE POLICY "auth_tokens_insert" ON "auth_tokens" FOR INSERT
  WITH CHECK (
    app.in_auth_context()
    OR app.is_super_admin()
    OR (purpose = 'INVITE' AND app.manages_learner(user_id))
  );
--> statement-breakpoint

CREATE POLICY "auth_tokens_update" ON "auth_tokens" FOR UPDATE
  USING (
    app.in_auth_context()
    OR app.is_super_admin()
    OR (purpose = 'INVITE' AND app.manages_learner(user_id))
  )
  WITH CHECK (
    app.in_auth_context()
    OR app.is_super_admin()
    OR (purpose = 'INVITE' AND app.manages_learner(user_id))
  );
--> statement-breakpoint

CREATE POLICY "auth_tokens_delete" ON "auth_tokens" FOR DELETE
  USING (app.in_auth_context() OR app.is_super_admin());
--> statement-breakpoint

-- ── sessions ──────────────────────────────────────────────────────────────────
-- Split by command so that ending a session is possible where reading or forging one is not.
DROP POLICY "sessions_all" ON "sessions";
--> statement-breakpoint

CREATE POLICY "sessions_select" ON "sessions" FOR SELECT
  USING (app.in_auth_context() OR user_id = app.current_user_id());
--> statement-breakpoint

CREATE POLICY "sessions_insert" ON "sessions" FOR INSERT
  WITH CHECK (app.in_auth_context() OR user_id = app.current_user_id());
--> statement-breakpoint

CREATE POLICY "sessions_update" ON "sessions" FOR UPDATE
  USING (app.in_auth_context() OR user_id = app.current_user_id())
  WITH CHECK (app.in_auth_context() OR user_id = app.current_user_id());
--> statement-breakpoint

-- Deactivating an account ends its sessions in the same transaction (handover §3). The
-- authoritative lock is still `resolveSession`, which re-reads the account on every request
-- and refuses one that is not ACTIVE; deleting the rows is what makes the sign-out immediate
-- rather than merely certain.
CREATE POLICY "sessions_delete" ON "sessions" FOR DELETE
  USING (
    app.in_auth_context()
    OR user_id = app.current_user_id()
    OR app.is_super_admin()
    OR app.manages_learner(user_id)
  );
