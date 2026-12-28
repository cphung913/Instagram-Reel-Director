CREATE TYPE "public"."clip_status" AS ENUM('processing', 'ready', 'failed');--> statement-breakpoint
CREATE TABLE "clips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"part_id" uuid NOT NULL,
	"folder" text NOT NULL,
	"pieces" integer NOT NULL,
	"status" "clip_status" DEFAULT 'processing' NOT NULL,
	"error" text,
	"problems" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tips" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"seconds" real,
	"words" text NOT NULL,
	"shot" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "chosen_clip_id" uuid;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "chosen_by_user" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clips" ADD CONSTRAINT "clips_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clips_part_id_index" ON "clips" USING btree ("part_id");--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_chosen_clip_id_clips_id_fk" FOREIGN KEY ("chosen_clip_id") REFERENCES "public"."clips"("id") ON DELETE set null ON UPDATE no action;