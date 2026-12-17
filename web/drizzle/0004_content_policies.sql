-- B4.1 — row-level security for the content tables.
--
-- B1.3 deliberately left these seven tables without policies, and said so in the schema:
-- content belongs to no facility, so there is no tenant question to answer, and who may
-- *edit* it is a matter of role (D12: Super Admin only), which the service layer checks.
--
-- B3 changed the argument. Every other table in this database states who may write to it,
-- so a forgotten guard in the application is caught by Postgres. Content was the one place
-- where `requireSuperAdmin()` was the only thing standing between a Facility Admin's session
-- and the training material every facility shares — one missing line in one route handler,
-- in a file nobody reviews twice, and a tenant could rewrite the platform's content. That is
-- not a tenancy risk, so BD5 never demanded a second lock here; it is a blast-radius risk,
-- which is the same reason BD5 asked for two locks in the first place.
--
-- So: writes to content require app.is_super_admin(). Reads stay open, because everyone needs
-- them — a learner plays a module, an admin sees its title on a roster, the assignment screen
-- lists what can be assigned. *Which* module a learner may see is decided by their assignment,
-- in the repository, not here; there is no row-level answer to "is this module mine?" when
-- the honest answer is "it is everybody's".
--
-- Two things this does NOT do, lest the comment be read as a promise:
--
--  * It does not protect the answer key. `answer_options.is_correct` is readable by any
--    signed-in caller, exactly as migration 0001 warned. Keeping the key out of a learner's
--    response is the API layer's job, done by selecting columns explicitly (B4.6), and no
--    policy here changes that.
--  * It does not stop the owner. These are ENABLE, not FORCE, so migrations and the seed —
--    which connect as the owner — are exempt, as everywhere else in this schema.

ALTER TABLE "training_modules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "scenario_videos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "decision_checkpoints" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "checkpoint_options" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "knowledge_assessments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assessment_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "answer_options" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

-- Readable by anyone the application has let in. The application decides *what* to select
-- and *to whom* to send it; the policy only insists there is a caller at all.
CREATE POLICY "training_modules_select" ON "training_modules" FOR SELECT USING (true);--> statement-breakpoint
CREATE POLICY "scenario_videos_select" ON "scenario_videos" FOR SELECT USING (true);--> statement-breakpoint
CREATE POLICY "decision_checkpoints_select" ON "decision_checkpoints" FOR SELECT USING (true);--> statement-breakpoint
CREATE POLICY "checkpoint_options_select" ON "checkpoint_options" FOR SELECT USING (true);--> statement-breakpoint
CREATE POLICY "knowledge_assessments_select" ON "knowledge_assessments" FOR SELECT USING (true);--> statement-breakpoint
CREATE POLICY "assessment_questions_select" ON "assessment_questions" FOR SELECT USING (true);--> statement-breakpoint
CREATE POLICY "answer_options_select" ON "answer_options" FOR SELECT USING (true);--> statement-breakpoint

-- Writes: Super Admin only (D12). One policy per table per command, because an UPDATE needs
-- both USING (which rows it may touch) and WITH CHECK (what it may leave behind) — B3 learned
-- the hard way that a policy permitting a command is not the same as a command finding its
-- rows.
CREATE POLICY "training_modules_insert" ON "training_modules" FOR INSERT WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "training_modules_update" ON "training_modules" FOR UPDATE USING (app.is_super_admin()) WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "training_modules_delete" ON "training_modules" FOR DELETE USING (app.is_super_admin());--> statement-breakpoint

CREATE POLICY "scenario_videos_insert" ON "scenario_videos" FOR INSERT WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "scenario_videos_update" ON "scenario_videos" FOR UPDATE USING (app.is_super_admin()) WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "scenario_videos_delete" ON "scenario_videos" FOR DELETE USING (app.is_super_admin());--> statement-breakpoint

CREATE POLICY "decision_checkpoints_insert" ON "decision_checkpoints" FOR INSERT WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "decision_checkpoints_update" ON "decision_checkpoints" FOR UPDATE USING (app.is_super_admin()) WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "decision_checkpoints_delete" ON "decision_checkpoints" FOR DELETE USING (app.is_super_admin());--> statement-breakpoint

CREATE POLICY "checkpoint_options_insert" ON "checkpoint_options" FOR INSERT WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "checkpoint_options_update" ON "checkpoint_options" FOR UPDATE USING (app.is_super_admin()) WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "checkpoint_options_delete" ON "checkpoint_options" FOR DELETE USING (app.is_super_admin());--> statement-breakpoint

CREATE POLICY "knowledge_assessments_insert" ON "knowledge_assessments" FOR INSERT WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "knowledge_assessments_update" ON "knowledge_assessments" FOR UPDATE USING (app.is_super_admin()) WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "knowledge_assessments_delete" ON "knowledge_assessments" FOR DELETE USING (app.is_super_admin());--> statement-breakpoint

CREATE POLICY "assessment_questions_insert" ON "assessment_questions" FOR INSERT WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "assessment_questions_update" ON "assessment_questions" FOR UPDATE USING (app.is_super_admin()) WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "assessment_questions_delete" ON "assessment_questions" FOR DELETE USING (app.is_super_admin());--> statement-breakpoint

CREATE POLICY "answer_options_insert" ON "answer_options" FOR INSERT WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "answer_options_update" ON "answer_options" FOR UPDATE USING (app.is_super_admin()) WITH CHECK (app.is_super_admin());--> statement-breakpoint
CREATE POLICY "answer_options_delete" ON "answer_options" FOR DELETE USING (app.is_super_admin());
