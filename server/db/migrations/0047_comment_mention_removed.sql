ALTER TABLE "app"."comment_mention" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
GRANT UPDATE ("added_at", "removed_at") ON "app"."comment_mention" TO app_rw;
