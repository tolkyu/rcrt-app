CREATE TABLE "app"."interview" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'SCHEDULED' NOT NULL,
	"meet_url" text,
	"scheduled_at" timestamp with time zone NOT NULL,
	"duration_minutes" smallint DEFAULT 45 NOT NULL,
	"interviewer_id" uuid,
	"result" text,
	"result_recorded_by" uuid,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "interview_kind_chk" CHECK ("app"."interview"."kind" IN ('SCREENING','TL_INTERVIEW')),
	CONSTRAINT "interview_status_chk" CHECK ("app"."interview"."status" IN ('SCHEDULED','RESCHEDULE_PENDING','COMPLETED','NO_SHOW_CANDIDATE','NO_SHOW_TL','CANCELLED')),
	CONSTRAINT "interview_duration_chk" CHECK ("app"."interview"."duration_minutes" BETWEEN 5 AND 480),
	CONSTRAINT "interview_meet_url_chk" CHECK ("app"."interview"."meet_url" IS NULL OR "app"."interview"."meet_url" ~ '^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}$'),
	CONSTRAINT "interview_meet_url_required_chk" CHECK (("app"."interview"."kind" = 'SCREENING' OR "app"."interview"."meet_url" IS NOT NULL) AND ("app"."interview"."status" <> 'COMPLETED' OR "app"."interview"."meet_url" IS NOT NULL)),
	CONSTRAINT "interview_interviewer_chk" CHECK ("app"."interview"."kind" <> 'TL_INTERVIEW' OR "app"."interview"."interviewer_id" IS NOT NULL),
	CONSTRAINT "interview_result_chk" CHECK (("app"."interview"."result" IS NULL OR ("app"."interview"."result" IN ('PASS','REJECT') AND "app"."interview"."kind" = 'TL_INTERVIEW' AND "app"."interview"."status" = 'COMPLETED')) AND ("app"."interview"."result_recorded_by" IS NULL OR "app"."interview"."result" IS NOT NULL)),
	CONSTRAINT "interview_completed_chk" CHECK (("app"."interview"."status" = 'COMPLETED') = ("app"."interview"."completed_at" IS NOT NULL)),
	CONSTRAINT "interview_cancelled_chk" CHECK (("app"."interview"."status" = 'CANCELLED') = ("app"."interview"."cancelled_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "app"."interview" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."application" ADD COLUMN "tl_decided_by" uuid;--> statement-breakpoint
ALTER TABLE "app"."application" ADD COLUMN "tl_rejected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."application" ADD COLUMN "tl_remind_on" date;--> statement-breakpoint
ALTER TABLE "app"."application" ADD COLUMN "tl_escalate_on" date;--> statement-breakpoint
ALTER TABLE "app"."application" ADD COLUMN "closed_from_stage" text;--> statement-breakpoint
ALTER TABLE "app"."application" ADD COLUMN "handover_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."application" ADD COLUMN "handover_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."rejection_reason" ADD COLUMN "offered_to_team_lead" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."interview" ADD CONSTRAINT "interview_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."application"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."interview" ADD CONSTRAINT "interview_interviewer_id_app_user_id_fk" FOREIGN KEY ("interviewer_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."interview" ADD CONSTRAINT "interview_result_recorded_by_app_user_id_fk" FOREIGN KEY ("result_recorded_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."interview" ADD CONSTRAINT "interview_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "interview_open_uq" ON "app"."interview" USING btree ("application_id") WHERE "app"."interview"."status" IN ('SCHEDULED','RESCHEDULE_PENDING');--> statement-breakpoint
CREATE INDEX "interview_application_idx" ON "app"."interview" USING btree ("application_id","scheduled_at" DESC NULLS FIRST);--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_tl_decided_by_app_user_id_fk" FOREIGN KEY ("tl_decided_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_board_vertical_idx" ON "app"."application" USING btree ("vertical_id","stage","stage_entered_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "app"."application"."deleted_at" IS NULL AND "app"."application"."stage" IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION');--> statement-breakpoint
CREATE INDEX "application_board_owner_idx" ON "app"."application" USING btree ("owner_id","stage","stage_entered_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "app"."application"."deleted_at" IS NULL AND "app"."application"."stage" IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION');--> statement-breakpoint
CREATE INDEX "application_board_sourcer_idx" ON "app"."application" USING btree ("sourcer_id","stage","stage_entered_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "app"."application"."deleted_at" IS NULL AND "app"."application"."stage" IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION');--> statement-breakpoint
CREATE INDEX "application_board_team_lead_idx" ON "app"."application" USING btree ("team_lead_id","stage","stage_entered_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "app"."application"."deleted_at" IS NULL AND "app"."application"."stage" IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION') AND "app"."application"."max_stage_reached" >= 3;--> statement-breakpoint
CREATE INDEX "application_handover_due_idx" ON "app"."application" USING btree ("handover_due_at") WHERE "app"."application"."handover_at" IS NULL AND "app"."application"."handover_due_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_closed_from_chk" CHECK ("app"."application"."closed_from_stage" IS NULL OR ("app"."application"."closed_from_stage" IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION') AND "app"."application"."stage" IN ('REJECTED','WITHDRAWN','PROBATION_FAILED')));--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_handover_chk" CHECK ("app"."application"."handover_at" IS NULL OR "app"."application"."handover_due_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_tl_remind_chk" CHECK (("app"."application"."tl_remind_on" IS NULL) = ("app"."application"."tl_escalate_on" IS NULL) AND ("app"."application"."tl_remind_on" IS NULL OR "app"."application"."tl_escalate_on" > "app"."application"."tl_remind_on"));--> statement-breakpoint
UPDATE "app"."rejection_reason" SET "offered_to_team_lead" = true WHERE "code" IN ('TL_DECLINED_PROFILE','SALARY_MISMATCH','OTHER');--> statement-breakpoint
UPDATE "app"."application" a SET "closed_from_stage" = e."from_stage"
FROM (
  SELECT DISTINCT ON ("application_id") "application_id", "payload"->>'from' AS "from_stage", "payload"->>'to' AS "to_stage"
  FROM "app"."entity_event"
  WHERE "type" = 'application.stage_changed' AND "application_id" IS NOT NULL
  ORDER BY "application_id", "id" DESC
) e
WHERE e."application_id" = a."id"
  AND a."stage" IN ('REJECTED','WITHDRAWN','PROBATION_FAILED')
  AND e."to_stage" = a."stage"
  AND e."from_stage" IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION');--> statement-breakpoint
REVOKE ALL ON "app"."interview" FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON app.interview FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;--> statement-breakpoint
GRANT SELECT, INSERT ON "app"."interview" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("status", "meet_url", "scheduled_at", "duration_minutes", "interviewer_id", "result", "result_recorded_by", "completed_at", "cancelled_at", "updated_at") ON "app"."interview" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("team_lead_id", "max_stage_reached", "tl_decision", "tl_decided_at", "tl_decided_by", "tl_rejected_at", "tl_remind_on", "tl_escalate_on", "closed_from_stage", "handover_due_at", "handover_at", "submitted_at") ON "app"."application" TO app_rw;--> statement-breakpoint
ALTER TABLE "app"."vacancy" DROP CONSTRAINT "vacancy_team_lead_chk";--> statement-breakpoint
ALTER TABLE "app"."vacancy" ADD CONSTRAINT "vacancy_team_lead_chk" CHECK ("app"."vacancy"."recruiter_initiated" OR "app"."vacancy"."team_lead_id" IS NOT NULL OR "app"."vacancy"."status" <> 'DRAFT');
