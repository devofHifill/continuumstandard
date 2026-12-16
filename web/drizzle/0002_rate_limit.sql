CREATE TABLE "rate_limit_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"bucket" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rate_limit_attempts_bucket_created_idx" ON "rate_limit_attempts" USING btree ("bucket","created_at");