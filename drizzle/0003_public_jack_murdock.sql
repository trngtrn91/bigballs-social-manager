CREATE TYPE "public"."player_sex" AS ENUM('male', 'female', 'other');--> statement-breakpoint
CREATE TYPE "public"."player_skill_tier" AS ENUM('green', 'red', 'orange');--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "sex" "player_sex";--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "skill_tier" "player_skill_tier" DEFAULT 'red' NOT NULL;--> statement-breakpoint
ALTER TABLE "players" DROP COLUMN "dupr_rating";