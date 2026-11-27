ALTER TABLE "sessions" ADD COLUMN "reclub_meet_code" varchar(32);--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "reclub_url" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "reclub_last_synced_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_reclub_meet_code_unique" ON "sessions" USING btree ("reclub_meet_code") WHERE "sessions"."reclub_meet_code" IS NOT NULL;