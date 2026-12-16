CREATE TYPE "public"."activity_type" AS ENUM('LEAD_RECEIVED', 'FACILITY_CREATED', 'FACILITY_DEACTIVATED', 'FACILITY_REACTIVATED', 'CONTENT_UPDATED', 'MODULE_STATUS_CHANGED', 'USER_CREATED', 'USER_DEACTIVATED', 'USER_REACTIVATED', 'INVITE_SENT', 'MODULE_ASSIGNED', 'MODULE_STARTED', 'MODULE_COMPLETED', 'ASSESSMENT_SUBMITTED');--> statement-breakpoint
CREATE TYPE "public"."auth_token_purpose" AS ENUM('INVITE', 'RESET');--> statement-breakpoint
CREATE TYPE "public"."module_status" AS ENUM('DRAFT', 'ACTIVE', 'DISABLED');--> statement-breakpoint
CREATE TYPE "public"."progress_status" AS ENUM('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('SUPER_ADMIN', 'FACILITY_ADMIN', 'LEARNER');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('INVITED', 'ACTIVE', 'DEACTIVATED');--> statement-breakpoint
CREATE TABLE "auth_tokens" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"purpose" "auth_token_purpose" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "facilities" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"contact_name" text NOT NULL,
	"contact_email" text NOT NULL,
	"phone" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"role" "role" NOT NULL,
	"facility_id" text,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"job_title" text,
	"status" "user_status" DEFAULT 'INVITED' NOT NULL,
	"password_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_id_facility_unique" UNIQUE("id","facility_id"),
	CONSTRAINT "users_super_admin_has_no_facility" CHECK (("users"."role" = 'SUPER_ADMIN' AND "users"."facility_id" IS NULL)
          OR ("users"."role" <> 'SUPER_ADMIN' AND "users"."facility_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "answer_options" (
	"id" text PRIMARY KEY NOT NULL,
	"question_id" text NOT NULL,
	"label" text NOT NULL,
	"is_correct" boolean DEFAULT false NOT NULL,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assessment_questions" (
	"id" text PRIMARY KEY NOT NULL,
	"assessment_id" text NOT NULL,
	"text" text NOT NULL,
	"feedback" text,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "checkpoint_options" (
	"id" text PRIMARY KEY NOT NULL,
	"checkpoint_id" text NOT NULL,
	"label" text NOT NULL,
	"rationale" text,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "decision_checkpoints" (
	"id" text PRIMARY KEY NOT NULL,
	"video_id" text NOT NULL,
	"timestamp_sec" integer NOT NULL,
	"prompt" text NOT NULL,
	"general_rationale" text,
	"sort_order" integer NOT NULL,
	CONSTRAINT "decision_checkpoints_timestamp_not_negative" CHECK ("decision_checkpoints"."timestamp_sec" >= 0)
);
--> statement-breakpoint
CREATE TABLE "knowledge_assessments" (
	"id" text PRIMARY KEY NOT NULL,
	"module_id" text NOT NULL,
	"pass_percent" integer DEFAULT 80 NOT NULL,
	"max_attempts" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_assessments_pass_percent_range" CHECK ("knowledge_assessments"."pass_percent" BETWEEN 1 AND 100),
	CONSTRAINT "knowledge_assessments_max_attempts_positive" CHECK ("knowledge_assessments"."max_attempts" IS NULL OR "knowledge_assessments"."max_attempts" > 0)
);
--> statement-breakpoint
CREATE TABLE "scenario_videos" (
	"id" text PRIMARY KEY NOT NULL,
	"module_id" text NOT NULL,
	"source_url" text NOT NULL,
	"poster_url" text,
	"captions_url" text,
	"duration_sec" integer NOT NULL,
	CONSTRAINT "scenario_videos_duration_positive" CHECK ("scenario_videos"."duration_sec" > 0)
);
--> statement-breakpoint
CREATE TABLE "training_modules" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"learning_objectives" text[] DEFAULT '{}'::text[] NOT NULL,
	"thumbnail_url" text NOT NULL,
	"estimated_minutes" integer NOT NULL,
	"status" "module_status" DEFAULT 'DRAFT' NOT NULL,
	"is_placeholder" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_modules_minutes_positive" CHECK ("training_modules"."estimated_minutes" > 0)
);
--> statement-breakpoint
CREATE TABLE "assessment_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"assessment_id" text NOT NULL,
	"facility_id" text NOT NULL,
	"score_percent" integer NOT NULL,
	"passed" boolean NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_attempts_score_range" CHECK ("assessment_attempts"."score_percent" BETWEEN 0 AND 100)
);
--> statement-breakpoint
CREATE TABLE "attempt_answers" (
	"attempt_id" text NOT NULL,
	"question_id" text NOT NULL,
	"option_id" text NOT NULL,
	CONSTRAINT "attempt_answers_pk" PRIMARY KEY("attempt_id","question_id")
);
--> statement-breakpoint
CREATE TABLE "checkpoint_responses" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"checkpoint_id" text NOT NULL,
	"option_id" text NOT NULL,
	"facility_id" text NOT NULL,
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checkpoint_responses_user_checkpoint_unique" UNIQUE("user_id","checkpoint_id")
);
--> statement-breakpoint
CREATE TABLE "learner_progress" (
	"user_id" text NOT NULL,
	"module_id" text NOT NULL,
	"facility_id" text NOT NULL,
	"status" "progress_status" DEFAULT 'NOT_STARTED' NOT NULL,
	"last_position_sec" integer DEFAULT 0 NOT NULL,
	"furthest_sec" integer DEFAULT 0 NOT NULL,
	"video_completed" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "learner_progress_pk" PRIMARY KEY("user_id","module_id"),
	CONSTRAINT "learner_progress_positions_not_negative" CHECK ("learner_progress"."last_position_sec" >= 0 AND "learner_progress"."furthest_sec" >= 0),
	CONSTRAINT "learner_progress_position_within_furthest" CHECK ("learner_progress"."last_position_sec" <= "learner_progress"."furthest_sec"),
	CONSTRAINT "learner_progress_completed_at_matches_status" CHECK (("learner_progress"."status" = 'COMPLETED') = ("learner_progress"."completed_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "training_assignments" (
	"id" text PRIMARY KEY NOT NULL,
	"facility_id" text NOT NULL,
	"user_id" text NOT NULL,
	"module_id" text NOT NULL,
	"assigned_by_id" text NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_assignments_user_module_unique" UNIQUE("user_id","module_id")
);
--> statement-breakpoint
CREATE TABLE "activity_events" (
	"id" text PRIMARY KEY NOT NULL,
	"type" "activity_type" NOT NULL,
	"actor_id" text,
	"facility_id" text,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"organization" text NOT NULL,
	"role" text,
	"phone" text,
	"facilities" text,
	"message" text,
	"source" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_facility_id_facilities_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_options" ADD CONSTRAINT "answer_options_question_id_assessment_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."assessment_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_assessment_id_knowledge_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."knowledge_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkpoint_options" ADD CONSTRAINT "checkpoint_options_checkpoint_id_decision_checkpoints_id_fk" FOREIGN KEY ("checkpoint_id") REFERENCES "public"."decision_checkpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_checkpoints" ADD CONSTRAINT "decision_checkpoints_video_id_scenario_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."scenario_videos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_assessments" ADD CONSTRAINT "knowledge_assessments_module_id_training_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."training_modules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scenario_videos" ADD CONSTRAINT "scenario_videos_module_id_training_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."training_modules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_assessment_id_knowledge_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."knowledge_assessments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_facility_id_facilities_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_user_facility_fk" FOREIGN KEY ("user_id","facility_id") REFERENCES "public"."users"("id","facility_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_answers" ADD CONSTRAINT "attempt_answers_attempt_id_assessment_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."assessment_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_answers" ADD CONSTRAINT "attempt_answers_question_id_assessment_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."assessment_questions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_answers" ADD CONSTRAINT "attempt_answers_option_id_answer_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."answer_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkpoint_responses" ADD CONSTRAINT "checkpoint_responses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkpoint_responses" ADD CONSTRAINT "checkpoint_responses_checkpoint_id_decision_checkpoints_id_fk" FOREIGN KEY ("checkpoint_id") REFERENCES "public"."decision_checkpoints"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkpoint_responses" ADD CONSTRAINT "checkpoint_responses_option_id_checkpoint_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."checkpoint_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkpoint_responses" ADD CONSTRAINT "checkpoint_responses_facility_id_facilities_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkpoint_responses" ADD CONSTRAINT "checkpoint_responses_user_facility_fk" FOREIGN KEY ("user_id","facility_id") REFERENCES "public"."users"("id","facility_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learner_progress" ADD CONSTRAINT "learner_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learner_progress" ADD CONSTRAINT "learner_progress_module_id_training_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."training_modules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learner_progress" ADD CONSTRAINT "learner_progress_facility_id_facilities_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learner_progress" ADD CONSTRAINT "learner_progress_user_facility_fk" FOREIGN KEY ("user_id","facility_id") REFERENCES "public"."users"("id","facility_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_facility_id_facilities_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_module_id_training_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."training_modules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_assigned_by_id_users_id_fk" FOREIGN KEY ("assigned_by_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_user_facility_fk" FOREIGN KEY ("user_id","facility_id") REFERENCES "public"."users"("id","facility_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_facility_id_facilities_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_tokens_user_purpose_idx" ON "auth_tokens" USING btree ("user_id","purpose");--> statement-breakpoint
CREATE INDEX "facilities_active_name_idx" ON "facilities" USING btree ("is_active","name");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "users_facility_status_idx" ON "users" USING btree ("facility_id","status");--> statement-breakpoint
CREATE INDEX "answer_options_question_idx" ON "answer_options" USING btree ("question_id","sort_order");--> statement-breakpoint
CREATE INDEX "assessment_questions_assessment_idx" ON "assessment_questions" USING btree ("assessment_id","sort_order");--> statement-breakpoint
CREATE INDEX "checkpoint_options_checkpoint_idx" ON "checkpoint_options" USING btree ("checkpoint_id","sort_order");--> statement-breakpoint
CREATE INDEX "decision_checkpoints_video_idx" ON "decision_checkpoints" USING btree ("video_id","timestamp_sec");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_assessments_module_unique" ON "knowledge_assessments" USING btree ("module_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scenario_videos_module_unique" ON "scenario_videos" USING btree ("module_id");--> statement-breakpoint
CREATE INDEX "training_modules_status_idx" ON "training_modules" USING btree ("status");--> statement-breakpoint
CREATE INDEX "assessment_attempts_user_assessment_idx" ON "assessment_attempts" USING btree ("user_id","assessment_id","submitted_at");--> statement-breakpoint
CREATE INDEX "assessment_attempts_facility_idx" ON "assessment_attempts" USING btree ("facility_id");--> statement-breakpoint
CREATE INDEX "attempt_answers_question_idx" ON "attempt_answers" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "checkpoint_responses_facility_idx" ON "checkpoint_responses" USING btree ("facility_id");--> statement-breakpoint
CREATE INDEX "checkpoint_responses_checkpoint_idx" ON "checkpoint_responses" USING btree ("checkpoint_id");--> statement-breakpoint
CREATE INDEX "learner_progress_facility_status_idx" ON "learner_progress" USING btree ("facility_id","status");--> statement-breakpoint
CREATE INDEX "learner_progress_module_idx" ON "learner_progress" USING btree ("module_id");--> statement-breakpoint
CREATE INDEX "training_assignments_facility_idx" ON "training_assignments" USING btree ("facility_id","assigned_at");--> statement-breakpoint
CREATE INDEX "training_assignments_user_idx" ON "training_assignments" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "activity_events_created_idx" ON "activity_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "activity_events_facility_created_idx" ON "activity_events" USING btree ("facility_id","created_at");--> statement-breakpoint
CREATE INDEX "activity_events_type_idx" ON "activity_events" USING btree ("type");--> statement-breakpoint
CREATE INDEX "leads_created_idx" ON "leads" USING btree ("created_at");