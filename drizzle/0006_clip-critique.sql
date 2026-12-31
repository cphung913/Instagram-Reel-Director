ALTER TABLE "clips" ADD COLUMN "critique_status" "clip_status";--> statement-breakpoint
ALTER TABLE "clips" ADD COLUMN "critique" jsonb;--> statement-breakpoint
ALTER TABLE "clips" ADD COLUMN "critique_error" text;