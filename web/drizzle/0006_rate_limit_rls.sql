-- Row-level security for `rate_limit_attempts` (BACKEND_PLAN B6.6 follow-up, decision BD5).
--
-- WHY THIS TABLE WAS MISSED, WHICH IS THE INTERESTING PART
-- RLS arrived in 0001. This table arrived in 0002. Nothing connected the two, and the reason
-- is a convenience set up in 0001 itself:
--
--   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO continuum_app;
--   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ... ON TABLES TO continuum_app;
--
-- `ALTER DEFAULT PRIVILEGES` means every table created afterwards is granted to the app role
-- automatically. Postgres has **no equivalent for row-level security**: there is no "default
-- enable RLS". So a new table inherits access by default and protection never. The convenience
-- that made new tables work without thinking is exactly what let one arrive unprotected.
--
-- WHAT THIS DOES AND DOES NOT BUY, HONESTLY
-- It does NOT add isolation. The table has no `facility_id` and no `user_id` — the bucket is a
-- SHA-256 of an email address or an IP — so there is nothing to scope a policy BY. Every policy
-- below is `true`, and a permissive policy protects no row from anyone who can already reach
-- the table.
--
-- What it buys is three smaller, real things:
--   1. The invariant "every table in this schema has RLS enabled" becomes TRUE, and therefore
--      checkable. A test now asserts it, so the next table cannot repeat this.
--   2. If this table ever gains a column worth scoping by, it gains it on a table where RLS is
--      already on and the policies are visible, rather than one silently exempt.
--   3. UPDATE becomes impossible — see below.
-- Claiming more than that would be worse than leaving the gap documented.
--
-- WHY THERE IS NO UPDATE POLICY, AND WHY THE GRANT GOES TOO
-- The limiter inserts a row, counts rows in a window, and deletes rows outside it. It never
-- updates one, and no reasonable change to it would: an attempt is a fact at a point in time.
-- So UPDATE is refused twice over — but the two refusals are NOT equivalent, which is the
-- reason for having both. Verified by granting UPDATE back temporarily and trying it:
--
--   with the grant revoked  ->  ERROR: permission denied for table rate_limit_attempts
--   with the grant restored ->  UPDATE 0
--
-- RLS with no permissive UPDATE policy does not raise: the rows are simply invisible to the
-- statement, so it affects none and reports success. A silent no-op is a weaker refusal than an
-- error, because code that expected to change something carries on believing it did. The grant
-- is the loud lock and the policy is the quiet one; keeping both means a mistake here fails
-- noisily rather than quietly.

ALTER TABLE "rate_limit_attempts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- The limiter runs BEFORE anyone is signed in — that is its whole job on the sign-in and
-- password-reset paths — so these cannot read `app.user_id` the way every other policy does.
-- A fail-closed policy here would fail closed on every request.
CREATE POLICY "rate_limit_attempts_select" ON "rate_limit_attempts" FOR SELECT USING (true);
--> statement-breakpoint
CREATE POLICY "rate_limit_attempts_insert" ON "rate_limit_attempts" FOR INSERT WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "rate_limit_attempts_delete" ON "rate_limit_attempts" FOR DELETE USING (true);
--> statement-breakpoint

-- Least privilege at the grant level too, not only in policy. 0001's blanket GRANT gave this
-- table UPDATE along with everything else; nothing has ever used it.
REVOKE UPDATE ON "rate_limit_attempts" FROM continuum_app;
