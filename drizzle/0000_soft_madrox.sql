CREATE TYPE "public"."attendance_status" AS ENUM('pending', 'checked_in', 'absent');--> statement-breakpoint
CREATE TYPE "public"."host_role" AS ENUM('main_host', 'sub_host');--> statement-breakpoint
CREATE TYPE "public"."match_status" AS ENUM('scheduled', 'in_progress', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('cash', 'bank_transfer', 'other');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('unpaid', 'paid');--> statement-breakpoint
CREATE TYPE "public"."payment_verification_status" AS ENUM('unverified', 'verified');--> statement-breakpoint
CREATE TYPE "public"."registration_status" AS ENUM('registered', 'walk_in', 'removed');--> statement-breakpoint
CREATE TYPE "public"."rotation_status" AS ENUM('proposed', 'approved', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."session_status" AS ENUM('draft', 'open', 'in_progress', 'closed');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('admin', 'host');--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid,
	"actor_user_id" uuid NOT NULL,
	"entity_type" varchar(100) NOT NULL,
	"entity_id" uuid NOT NULL,
	"action" varchar(100) NOT NULL,
	"before_data" jsonb,
	"after_data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "court_availability" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"court_id" uuid NOT NULL,
	"available_from" time NOT NULL,
	"available_until" time NOT NULL,
	CONSTRAINT "court_availability_window_check" CHECK ("court_availability"."available_until" > "court_availability"."available_from")
);
--> statement-breakpoint
CREATE TABLE "courts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"team_number" smallint NOT NULL,
	"slot" smallint NOT NULL,
	CONSTRAINT "match_players_team_check" CHECK ("match_players"."team_number" IN (1, 2)),
	CONSTRAINT "match_players_slot_check" CHECK ("match_players"."slot" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"rotation_round_id" uuid,
	"court_id" uuid NOT NULL,
	"match_number" integer NOT NULL,
	"status" "match_status" DEFAULT 'scheduled' NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"team1_score" integer,
	"team2_score" integer,
	"winner_team" smallint,
	"recorded_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matches_winner_team_check" CHECK ("matches"."winner_team" IS NULL OR "matches"."winner_team" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_participant_id" uuid NOT NULL,
	"amount_due" integer NOT NULL,
	"amount_paid" integer DEFAULT 0 NOT NULL,
	"status" "payment_status" DEFAULT 'unpaid' NOT NULL,
	"payment_method" "payment_method",
	"verification_status" "payment_verification_status" DEFAULT 'unverified' NOT NULL,
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"notes" text,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_session_participant_id_unique" UNIQUE("session_participant_id"),
	CONSTRAINT "payments_amount_due_check" CHECK ("payments"."amount_due" >= 0),
	CONSTRAINT "payments_amount_paid_check" CHECK ("payments"."amount_paid" >= 0)
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" varchar(255) NOT NULL,
	"reclub_id" varchar(128),
	"phone" varchar(64),
	"dupr_rating" numeric(4, 2),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rotation_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"round_number" integer NOT NULL,
	"status" "rotation_status" DEFAULT 'proposed' NOT NULL,
	"scheduled_at" time NOT NULL,
	"generated_by" uuid NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session_expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"category" varchar(100) NOT NULL,
	"description" text NOT NULL,
	"amount" integer NOT NULL,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_expenses_amount_check" CHECK ("session_expenses"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "session_hosts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"host_role" "host_role" NOT NULL,
	"can_manage_players" boolean DEFAULT false NOT NULL,
	"can_manage_courts" boolean DEFAULT false NOT NULL,
	"can_manage_rotations" boolean DEFAULT false NOT NULL,
	"can_record_results" boolean DEFAULT false NOT NULL,
	"can_manage_payments" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"registration_status" "registration_status" DEFAULT 'registered' NOT NULL,
	"attendance_status" "attendance_status" DEFAULT 'pending' NOT NULL,
	"checked_in_at" timestamp with time zone,
	"paused_for_rotation" boolean DEFAULT false NOT NULL,
	"ticket_price_override" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"venue" varchar(255) NOT NULL,
	"default_start_time" time NOT NULL,
	"default_end_time" time NOT NULL,
	"ticket_price" integer NOT NULL,
	"max_capacity" integer NOT NULL,
	"court_count" integer NOT NULL,
	"target_matches_per_player" integer DEFAULT 9 NOT NULL,
	"court_configs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_templates_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"session_date" date NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	"venue" varchar(255) NOT NULL,
	"ticket_price" integer NOT NULL,
	"max_capacity" integer NOT NULL,
	"target_matches_per_player" integer DEFAULT 9 NOT NULL,
	"status" "session_status" DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_time_check" CHECK ("sessions"."end_time" > "sessions"."start_time"),
	CONSTRAINT "sessions_ticket_price_check" CHECK ("sessions"."ticket_price" >= 0),
	CONSTRAINT "sessions_capacity_check" CHECK ("sessions"."max_capacity" > 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"full_name" varchar(255) NOT NULL,
	"role" "user_role" DEFAULT 'host' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court_availability" ADD CONSTRAINT "court_availability_court_id_courts_id_fk" FOREIGN KEY ("court_id") REFERENCES "public"."courts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courts" ADD CONSTRAINT "courts_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_players" ADD CONSTRAINT "match_players_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_players" ADD CONSTRAINT "match_players_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_rotation_round_id_rotation_rounds_id_fk" FOREIGN KEY ("rotation_round_id") REFERENCES "public"."rotation_rounds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_court_id_courts_id_fk" FOREIGN KEY ("court_id") REFERENCES "public"."courts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_session_participant_id_session_participants_id_fk" FOREIGN KEY ("session_participant_id") REFERENCES "public"."session_participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rotation_rounds" ADD CONSTRAINT "rotation_rounds_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rotation_rounds" ADD CONSTRAINT "rotation_rounds_generated_by_users_id_fk" FOREIGN KEY ("generated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rotation_rounds" ADD CONSTRAINT "rotation_rounds_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_expenses" ADD CONSTRAINT "session_expenses_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_expenses" ADD CONSTRAINT "session_expenses_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_hosts" ADD CONSTRAINT "session_hosts_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_hosts" ADD CONSTRAINT "session_hosts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_participants" ADD CONSTRAINT "session_participants_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_participants" ADD CONSTRAINT "session_participants_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_templates" ADD CONSTRAINT "session_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_session_created_idx" ON "audit_logs" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "court_availability_court_idx" ON "court_availability" USING btree ("court_id");--> statement-breakpoint
CREATE UNIQUE INDEX "courts_session_name_unique" ON "courts" USING btree ("session_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "match_players_match_player_unique" ON "match_players" USING btree ("match_id","player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "match_players_match_team_slot_unique" ON "match_players" USING btree ("match_id","team_number","slot");--> statement-breakpoint
CREATE INDEX "match_players_player_match_idx" ON "match_players" USING btree ("player_id","match_id");--> statement-breakpoint
CREATE UNIQUE INDEX "matches_session_number_unique" ON "matches" USING btree ("session_id","match_number");--> statement-breakpoint
CREATE INDEX "matches_session_status_idx" ON "matches" USING btree ("session_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "players_reclub_id_unique" ON "players" USING btree ("reclub_id") WHERE "players"."reclub_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "players_full_name_lower_idx" ON "players" USING btree (LOWER("full_name"));--> statement-breakpoint
CREATE UNIQUE INDEX "rotation_rounds_session_number_unique" ON "rotation_rounds" USING btree ("session_id","round_number");--> statement-breakpoint
CREATE INDEX "rotation_rounds_session_status_idx" ON "rotation_rounds" USING btree ("session_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "session_hosts_session_user_unique" ON "session_hosts" USING btree ("session_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "session_hosts_main_host_unique" ON "session_hosts" USING btree ("session_id") WHERE "session_hosts"."host_role" = 'main_host';--> statement-breakpoint
CREATE UNIQUE INDEX "session_participants_session_player_unique" ON "session_participants" USING btree ("session_id","player_id");--> statement-breakpoint
CREATE INDEX "session_participants_attendance_idx" ON "session_participants" USING btree ("session_id","attendance_status");--> statement-breakpoint
CREATE INDEX "sessions_status_date_idx" ON "sessions" USING btree ("status","session_date");