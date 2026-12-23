CREATE TABLE "app"."notification_delivery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"channel" text DEFAULT 'EMAIL' NOT NULL,
	"recipient_kind" text NOT NULL,
	"recipient_user_id" uuid,
	"recipient_candidate_id" uuid,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"reason_code" text,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"provider_message_id" text,
	"last_error_code" text,
	"dedupe_key" text NOT NULL,
	"manual_sent_on" date,
	"manual_by" uuid,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_status_chk" CHECK ("app"."notification_delivery"."status" IN ('PENDING','RETRY','SENT','DELIVERED','BOUNCED','FAILED','CANCELLED','SKIPPED','MANUAL_REQUIRED','SENT_MANUALLY')),
	CONSTRAINT "delivery_recipient_chk" CHECK (("app"."notification_delivery"."recipient_kind" = 'USER' AND "app"."notification_delivery"."recipient_user_id" IS NOT NULL AND "app"."notification_delivery"."recipient_candidate_id" IS NULL) OR ("app"."notification_delivery"."recipient_kind" = 'CANDIDATE' AND "app"."notification_delivery"."recipient_candidate_id" IS NOT NULL AND "app"."notification_delivery"."recipient_user_id" IS NULL)),
	CONSTRAINT "delivery_due_chk" CHECK (("app"."notification_delivery"."status" IN ('PENDING','RETRY')) = ("app"."notification_delivery"."next_attempt_at" IS NOT NULL)),
	CONSTRAINT "delivery_manual_chk" CHECK (("app"."notification_delivery"."status" = 'SENT_MANUALLY') = ("app"."notification_delivery"."manual_sent_on" IS NOT NULL) AND ("app"."notification_delivery"."status" = 'SENT_MANUALLY') = ("app"."notification_delivery"."manual_by" IS NOT NULL)),
	CONSTRAINT "delivery_attempts_chk" CHECK ("app"."notification_delivery"."attempts" BETWEEN 0 AND 8)
);--> statement-breakpoint
ALTER TABLE "app"."notification_delivery" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."reschedule_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"interview_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"status" text DEFAULT 'PENDING_RECRUITER' NOT NULL,
	"slots" jsonb NOT NULL,
	"counter_slots" jsonb,
	"confirmed_slot_at" timestamp with time zone,
	"answered_by" uuid,
	"answered_at" timestamp with time zone,
	"closed_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reschedule_status_chk" CHECK ("app"."reschedule_request"."status" IN ('PENDING_RECRUITER','PENDING_TL','CONFIRMED','CANCELLED')),
	CONSTRAINT "reschedule_slots_chk" CHECK (CASE WHEN jsonb_typeof("app"."reschedule_request"."slots") = 'array' THEN jsonb_array_length("app"."reschedule_request"."slots") BETWEEN 1 AND 3 ELSE false END),
	CONSTRAINT "reschedule_counter_chk" CHECK ("app"."reschedule_request"."counter_slots" IS NULL OR CASE WHEN jsonb_typeof("app"."reschedule_request"."counter_slots") = 'array' THEN jsonb_array_length("app"."reschedule_request"."counter_slots") BETWEEN 1 AND 3 ELSE false END),
	CONSTRAINT "reschedule_pending_tl_chk" CHECK ("app"."reschedule_request"."status" <> 'PENDING_TL' OR "app"."reschedule_request"."counter_slots" IS NOT NULL),
	CONSTRAINT "reschedule_confirmed_chk" CHECK (("app"."reschedule_request"."status" = 'CONFIRMED') = ("app"."reschedule_request"."confirmed_slot_at" IS NOT NULL)),
	CONSTRAINT "reschedule_closed_chk" CHECK (("app"."reschedule_request"."status" = 'CANCELLED') = ("app"."reschedule_request"."closed_reason" IS NOT NULL) AND ("app"."reschedule_request"."closed_reason" IS NULL OR "app"."reschedule_request"."closed_reason" IN ('SUPERSEDED','TIME_CHANGED','NO_SHOW','CLOSED')))
);--> statement-breakpoint
ALTER TABLE "app"."reschedule_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."interview" ADD COLUMN "schedule_revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."notification_delivery" ADD CONSTRAINT "notification_delivery_recipient_user_id_app_user_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."notification_delivery" ADD CONSTRAINT "notification_delivery_recipient_candidate_id_candidate_id_fk" FOREIGN KEY ("recipient_candidate_id") REFERENCES "app"."candidate"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."notification_delivery" ADD CONSTRAINT "notification_delivery_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."application"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."notification_delivery" ADD CONSTRAINT "notification_delivery_manual_by_app_user_id_fk" FOREIGN KEY ("manual_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."reschedule_request" ADD CONSTRAINT "reschedule_request_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."application"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."reschedule_request" ADD CONSTRAINT "reschedule_request_requested_by_app_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."reschedule_request" ADD CONSTRAINT "reschedule_request_answered_by_app_user_id_fk" FOREIGN KEY ("answered_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."interview" ADD CONSTRAINT "interview_id_application_uq" UNIQUE("id","application_id");--> statement-breakpoint
ALTER TABLE "app"."reschedule_request" ADD CONSTRAINT "reschedule_request_interview_application_fk" FOREIGN KEY ("interview_id","application_id") REFERENCES "app"."interview"("id","application_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_delivery_dedupe_uq" ON "app"."notification_delivery" USING btree ("dedupe_key");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_delivery_provider_uq" ON "app"."notification_delivery" USING btree ("provider_message_id") WHERE "app"."notification_delivery"."provider_message_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "notification_delivery_due_idx" ON "app"."notification_delivery" USING btree ("next_attempt_at") WHERE "app"."notification_delivery"."status" IN ('PENDING','RETRY');--> statement-breakpoint
CREATE INDEX "notification_delivery_application_idx" ON "app"."notification_delivery" USING btree ("application_id","created_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "notification_delivery_candidate_due_idx" ON "app"."notification_delivery" USING btree ("recipient_candidate_id") WHERE "app"."notification_delivery"."status" IN ('PENDING','RETRY');--> statement-breakpoint
CREATE UNIQUE INDEX "reschedule_pending_uq" ON "app"."reschedule_request" USING btree ("interview_id") WHERE "app"."reschedule_request"."status" IN ('PENDING_RECRUITER','PENDING_TL');--> statement-breakpoint
CREATE INDEX "reschedule_pending_idx" ON "app"."reschedule_request" USING btree ("application_id") WHERE "app"."reschedule_request"."status" IN ('PENDING_RECRUITER','PENDING_TL');--> statement-breakpoint
CREATE INDEX "reschedule_application_idx" ON "app"."reschedule_request" USING btree ("application_id","created_at");--> statement-breakpoint
CREATE INDEX "interview_calendar_idx" ON "app"."interview" USING btree ("scheduled_at","id") WHERE "app"."interview"."status" <> 'CANCELLED';--> statement-breakpoint
ALTER TABLE "app"."interview" ADD CONSTRAINT "interview_revision_chk" CHECK ("app"."interview"."schedule_revision" > 0);--> statement-breakpoint
ALTER TABLE "app"."interview" ADD CONSTRAINT "interview_tl_result_chk" CHECK ("app"."interview"."kind" <> 'TL_INTERVIEW' OR "app"."interview"."status" <> 'COMPLETED' OR "app"."interview"."result" IS NOT NULL);--> statement-breakpoint
REVOKE ALL ON "app"."reschedule_request", "app"."notification_delivery" FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON app.reschedule_request, app.notification_delivery FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;--> statement-breakpoint
GRANT SELECT, INSERT ON "app"."reschedule_request", "app"."notification_delivery" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("status", "counter_slots", "confirmed_slot_at", "answered_by", "answered_at", "closed_reason", "updated_at") ON "app"."reschedule_request" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("status", "reason_code", "attempts", "next_attempt_at", "provider_message_id", "last_error_code", "manual_sent_on", "manual_by", "sent_at", "recipient_candidate_id", "updated_at") ON "app"."notification_delivery" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("schedule_revision") ON "app"."interview" TO app_rw;
