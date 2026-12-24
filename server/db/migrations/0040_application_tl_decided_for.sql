ALTER TABLE "app"."application" ADD COLUMN "tl_decided_for" uuid;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_tl_decided_for_app_user_id_fk" FOREIGN KEY ("tl_decided_for") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
UPDATE "app"."application" SET "tl_decided_for" = "team_lead_id" WHERE "tl_decided_by" IS NOT NULL;--> statement-breakpoint
GRANT UPDATE ("tl_decided_for") ON "app"."application" TO app_rw;
