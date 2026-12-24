ALTER TABLE "app"."interview" ADD COLUMN "result_recorded_for" uuid;--> statement-breakpoint
ALTER TABLE "app"."interview" ADD CONSTRAINT "interview_result_recorded_for_app_user_id_fk" FOREIGN KEY ("result_recorded_for") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."interview" ADD CONSTRAINT "interview_result_for_chk" CHECK ("app"."interview"."result_recorded_for" IS NULL OR "app"."interview"."result" IS NOT NULL);--> statement-breakpoint
GRANT UPDATE ("result_recorded_for") ON "app"."interview" TO app_rw;
