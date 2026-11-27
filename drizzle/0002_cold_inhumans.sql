CREATE TABLE "session_queues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"queue_number" integer NOT NULL,
	"slots" jsonb DEFAULT '[null,null,null,null]'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "is_exempt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "exempt_reason" varchar(100);--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "is_member" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "auto_close_disabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "session_queues" ADD CONSTRAINT "session_queues_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "session_queues_session_number_unique" ON "session_queues" USING btree ("session_id","queue_number");