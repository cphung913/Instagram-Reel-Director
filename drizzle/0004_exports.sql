CREATE TYPE "public"."export_status" AS ENUM('processing', 'ready', 'failed');--> statement-breakpoint
CREATE TABLE "reel_exports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reel_id" uuid NOT NULL,
	"clip_ids" jsonb NOT NULL,
	"folder" text NOT NULL,
	"status" "export_status" DEFAULT 'processing' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reel_exports" ADD CONSTRAINT "reel_exports_reel_id_reels_id_fk" FOREIGN KEY ("reel_id") REFERENCES "public"."reels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reel_exports_reel_id_index" ON "reel_exports" USING btree ("reel_id");