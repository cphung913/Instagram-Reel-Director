CREATE TYPE "public"."idea_source" AS ENUM('suggested', 'typed');--> statement-breakpoint
CREATE TYPE "public"."idea_status" AS ENUM('pending', 'accepted', 'rejected');--> statement-breakpoint
CREATE TABLE "ideas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"hook" text NOT NULL,
	"fit" text DEFAULT '' NOT NULL,
	"source" "idea_source" NOT NULL,
	"status" "idea_status" DEFAULT 'pending' NOT NULL,
	"decision_reason" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "past_reels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"instagram_media_id" text NOT NULL,
	"posted_at" timestamp with time zone NOT NULL,
	"permalink" text,
	"caption" text,
	"results" jsonb NOT NULL,
	CONSTRAINT "past_reels_user_id_instagram_media_id_unique" UNIQUE("user_id","instagram_media_id")
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"topics" text DEFAULT '' NOT NULL,
	"audience" text DEFAULT '' NOT NULL,
	"style" text DEFAULT '' NOT NULL,
	"taste_summary" text DEFAULT '' NOT NULL,
	"taste_edited" boolean DEFAULT false NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "busy_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ideas" ADD CONSTRAINT "ideas_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "past_reels" ADD CONSTRAINT "past_reels_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ideas_user_id_status_index" ON "ideas" USING btree ("user_id","status");