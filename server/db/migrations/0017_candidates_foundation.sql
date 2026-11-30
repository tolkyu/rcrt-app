DO $extension_schema$
DECLARE extension_schema name;
BEGIN
  SELECT n.nspname INTO STRICT extension_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pg_trgm';
  PERFORM pg_catalog.set_config('app.migration_search_path', pg_catalog.current_setting('search_path'), true);
  PERFORM pg_catalog.set_config('search_path', format('pg_catalog, app, %I', extension_schema), true);
END
$extension_schema$;
--> statement-breakpoint
CREATE FUNCTION app.stage_rank(stage text) RETURNS smallint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $rank$
  SELECT CASE stage
    WHEN 'NEW' THEN 1 WHEN 'IN_WORK' THEN 2 WHEN 'SUBMITTED_TO_TL' THEN 3 WHEN 'TL_INTERVIEW' THEN 4
    WHEN 'POLYGRAPH' THEN 5 WHEN 'OFFER' THEN 6 WHEN 'PROBATION' THEN 7 WHEN 'PROBATION_PASSED' THEN 8
    ELSE 0 END::smallint
$rank$;
--> statement-breakpoint
CREATE TABLE "app"."application" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"vacancy_id" uuid NOT NULL,
	"vertical_id" uuid NOT NULL,
	"position_id" uuid,
	"team_lead_id" uuid,
	"stage" text DEFAULT 'NEW' NOT NULL,
	"max_stage_reached" smallint DEFAULT 1 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"owner_id" uuid NOT NULL,
	"sourcer_id" uuid NOT NULL,
	"source_type" text NOT NULL,
	"tl_decision" text,
	"tl_decided_at" timestamp with time zone,
	"routed" boolean DEFAULT false NOT NULL,
	"routed_from_application_id" uuid,
	"reactivated_from_application_id" uuid,
	"closed_reason_code" text,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"submitted_at" timestamp with time zone,
	"stage_entered_at" timestamp with time zone NOT NULL,
	"last_activity_at" timestamp with time zone NOT NULL,
	"created_by" uuid,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	"delete_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_id_vertical_uq" UNIQUE("id","vertical_id"),
	CONSTRAINT "application_version_chk" CHECK ("app"."application"."version" > 0),
	CONSTRAINT "application_stage_chk" CHECK ("app"."application"."stage" IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION','PROBATION_PASSED','REJECTED','WITHDRAWN','PROBATION_FAILED')),
	CONSTRAINT "application_max_stage_chk" CHECK ("app"."application"."max_stage_reached" BETWEEN 1 AND 8 AND "app"."application"."max_stage_reached" >= app.stage_rank("app"."application"."stage")),
	CONSTRAINT "application_closed_chk" CHECK (("app"."application"."closed_at" IS NULL) = ("app"."application"."stage" IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION'))),
	CONSTRAINT "application_reason_chk" CHECK ("app"."application"."stage" <> 'REJECTED' OR "app"."application"."closed_reason_code" IS NOT NULL),
	CONSTRAINT "application_routed_chk" CHECK (NOT "app"."application"."routed" OR "app"."application"."stage" = 'REJECTED'),
	CONSTRAINT "application_source_chk" CHECK ("app"."application"."source_type" IN ('DIRECT','POSITION','ROUTED') AND ("app"."application"."source_type" = 'ROUTED') = ("app"."application"."routed_from_application_id" IS NOT NULL)),
	CONSTRAINT "application_tl_decision_chk" CHECK ("app"."application"."tl_decision" IS NULL OR ("app"."application"."tl_decision" IN ('PENDING','ACCEPTED') AND "app"."application"."max_stage_reached" >= 3)),
	CONSTRAINT "application_soft_delete_chk" CHECK (("app"."application"."deleted_at" IS NULL) = ("app"."application"."deleted_by" IS NULL) AND ("app"."application"."deleted_at" IS NULL OR "app"."application"."delete_reason" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "app"."application" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."candidate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_no" bigint GENERATED ALWAYS AS IDENTITY (sequence name "app"."candidate_public_no_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"vertical_id" uuid NOT NULL,
	"full_name" text,
	"email" text,
	"email_normalized" text,
	"phone" text,
	"phone_e164" text,
	"telegram" text,
	"telegram_normalized" text,
	"linkedin_url" text,
	"linkedin_normalized" text,
	"portfolio_urls" text[] DEFAULT '{}' NOT NULL,
	"location" text,
	"current_company" text,
	"current_title" text,
	"expected_salary_minor" bigint,
	"expected_salary_currency" char(3),
	"summary_doc" jsonb,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"source_channel" text,
	"consent_given_on" date,
	"former_employee" boolean DEFAULT false NOT NULL,
	"former_employee_left_on" date,
	"sourcer_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"sourcer_since" timestamp with time zone NOT NULL,
	"last_activity_at" timestamp with time zone NOT NULL,
	"merged_into_id" uuid,
	"photo_file_id" uuid,
	"search_name" text DEFAULT '' NOT NULL,
	"search_contacts" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"purged_at" timestamp with time zone,
	"purged_by" uuid,
	"created_by" uuid,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	"delete_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidate_photo_file_uq" UNIQUE("photo_file_id"),
	CONSTRAINT "candidate_public_no_uq" UNIQUE("public_no"),
	CONSTRAINT "candidate_version_chk" CHECK ("app"."candidate"."version" > 0),
	CONSTRAINT "candidate_name_chk" CHECK ("app"."candidate"."purged_at" IS NOT NULL OR "app"."candidate"."full_name" IS NOT NULL),
	CONSTRAINT "candidate_purged_pii_null_chk" CHECK ("app"."candidate"."purged_at" IS NULL OR num_nonnulls("app"."candidate"."full_name", "app"."candidate"."email", "app"."candidate"."email_normalized", "app"."candidate"."phone", "app"."candidate"."phone_e164", "app"."candidate"."telegram", "app"."candidate"."telegram_normalized", "app"."candidate"."linkedin_url", "app"."candidate"."linkedin_normalized", "app"."candidate"."location", "app"."candidate"."current_company", "app"."candidate"."current_title", "app"."candidate"."expected_salary_minor", "app"."candidate"."summary_doc", "app"."candidate"."former_employee_left_on", "app"."candidate"."photo_file_id") = 0),
	CONSTRAINT "candidate_search_chk" CHECK ("app"."candidate"."purged_at" IS NULL OR ("app"."candidate"."search_name" = '' AND "app"."candidate"."search_contacts" = '')),
	CONSTRAINT "candidate_tags_chk" CHECK (cardinality("app"."candidate"."tags") <= 20),
	CONSTRAINT "candidate_keys_chk" CHECK (("app"."candidate"."email" IS NOT NULL OR "app"."candidate"."email_normalized" IS NULL) AND ("app"."candidate"."phone" IS NOT NULL OR "app"."candidate"."phone_e164" IS NULL) AND ("app"."candidate"."telegram" IS NOT NULL OR "app"."candidate"."telegram_normalized" IS NULL) AND ("app"."candidate"."linkedin_url" IS NOT NULL OR "app"."candidate"."linkedin_normalized" IS NULL)),
	CONSTRAINT "candidate_linkedin_chk" CHECK ("app"."candidate"."linkedin_url" ~ '^https://'),
	CONSTRAINT "candidate_salary_chk" CHECK (("app"."candidate"."expected_salary_minor" IS NULL) = ("app"."candidate"."expected_salary_currency" IS NULL) AND ("app"."candidate"."expected_salary_minor" IS NULL OR "app"."candidate"."expected_salary_minor" >= 0) AND ("app"."candidate"."expected_salary_currency" IS NULL OR "app"."candidate"."expected_salary_currency" ~ '^[A-Z]{3}$')),
	CONSTRAINT "candidate_source_channel_chk" CHECK ("app"."candidate"."source_channel" IN ('LINKEDIN','DJINNI','TELEGRAM','REFERRAL','OTHER')),
	CONSTRAINT "candidate_former_employee_chk" CHECK ("app"."candidate"."former_employee" OR "app"."candidate"."former_employee_left_on" IS NULL),
	CONSTRAINT "candidate_merged_chk" CHECK ("app"."candidate"."merged_into_id" <> "app"."candidate"."id"),
	CONSTRAINT "candidate_soft_delete_chk" CHECK (("app"."candidate"."deleted_at" IS NULL) = ("app"."candidate"."deleted_by" IS NULL) AND ("app"."candidate"."deleted_at" IS NULL OR "app"."candidate"."delete_reason" IS NOT NULL OR "app"."candidate"."purged_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "app"."candidate" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."candidate_vertical_transfer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"from_vertical_id" uuid NOT NULL,
	"to_vertical_id" uuid NOT NULL,
	"transferred_by" uuid NOT NULL,
	"transferred_at" timestamp with time zone NOT NULL,
	"event_id" bigint NOT NULL,
	CONSTRAINT "candidate_vertical_transfer_event_uq" UNIQUE("event_id"),
	CONSTRAINT "candidate_vertical_transfer_chk" CHECK ("app"."candidate_vertical_transfer"."from_vertical_id" <> "app"."candidate_vertical_transfer"."to_vertical_id")
);
--> statement-breakpoint
ALTER TABLE "app"."candidate_vertical_transfer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."rejection_reason" (
	"code" text PRIMARY KEY NOT NULL,
	"label_uk" text NOT NULL,
	"requires_comment" boolean DEFAULT false NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rejection_reason_code_chk" CHECK ("app"."rejection_reason"."code" ~ '^[A-Z][A-Z0-9_]*$'),
	CONSTRAINT "rejection_reason_system_chk" CHECK (NOT "app"."rejection_reason"."is_system" OR "app"."rejection_reason"."is_active")
);
--> statement-breakpoint
ALTER TABLE "app"."rejection_reason" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "app"."candidate"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_team_lead_id_app_user_id_fk" FOREIGN KEY ("team_lead_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_owner_id_app_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_sourcer_id_app_user_id_fk" FOREIGN KEY ("sourcer_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_routed_from_application_id_application_id_fk" FOREIGN KEY ("routed_from_application_id") REFERENCES "app"."application"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_reactivated_from_application_id_application_id_fk" FOREIGN KEY ("reactivated_from_application_id") REFERENCES "app"."application"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_closed_reason_code_rejection_reason_code_fk" FOREIGN KEY ("closed_reason_code") REFERENCES "app"."rejection_reason"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_closed_by_app_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_deleted_by_app_user_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_vacancy_vertical_fk" FOREIGN KEY ("vacancy_id","vertical_id") REFERENCES "app"."vacancy"("id","vertical_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_position_vertical_fk" FOREIGN KEY ("position_id","vertical_id") REFERENCES "app"."position"("id","vertical_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate" ADD CONSTRAINT "candidate_vertical_id_vertical_id_fk" FOREIGN KEY ("vertical_id") REFERENCES "app"."vertical"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate" ADD CONSTRAINT "candidate_sourcer_id_app_user_id_fk" FOREIGN KEY ("sourcer_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate" ADD CONSTRAINT "candidate_owner_id_app_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate" ADD CONSTRAINT "candidate_merged_into_id_candidate_id_fk" FOREIGN KEY ("merged_into_id") REFERENCES "app"."candidate"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate" ADD CONSTRAINT "candidate_photo_file_id_file_object_id_fk" FOREIGN KEY ("photo_file_id") REFERENCES "app"."file_object"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate" ADD CONSTRAINT "candidate_purged_by_app_user_id_fk" FOREIGN KEY ("purged_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate" ADD CONSTRAINT "candidate_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate" ADD CONSTRAINT "candidate_deleted_by_app_user_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate_vertical_transfer" ADD CONSTRAINT "candidate_vertical_transfer_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "app"."candidate"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate_vertical_transfer" ADD CONSTRAINT "candidate_vertical_transfer_from_vertical_id_vertical_id_fk" FOREIGN KEY ("from_vertical_id") REFERENCES "app"."vertical"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate_vertical_transfer" ADD CONSTRAINT "candidate_vertical_transfer_to_vertical_id_vertical_id_fk" FOREIGN KEY ("to_vertical_id") REFERENCES "app"."vertical"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate_vertical_transfer" ADD CONSTRAINT "candidate_vertical_transfer_transferred_by_app_user_id_fk" FOREIGN KEY ("transferred_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate_vertical_transfer" ADD CONSTRAINT "candidate_vertical_transfer_event_id_entity_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "app"."entity_event"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_vacancy_stage_idx" ON "app"."application" USING btree ("vacancy_id","stage","stage_entered_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "app"."application"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "application_candidate_idx" ON "app"."application" USING btree ("candidate_id","created_at" DESC NULLS FIRST) WHERE "app"."application"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "application_owner_idx" ON "app"."application" USING btree ("owner_id","candidate_id") WHERE "app"."application"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "application_team_lead_idx" ON "app"."application" USING btree ("team_lead_id","candidate_id") WHERE "app"."application"."deleted_at" IS NULL AND "app"."application"."max_stage_reached" >= 3;--> statement-breakpoint
CREATE INDEX "application_vertical_stage_idx" ON "app"."application" USING btree ("vertical_id","max_stage_reached","candidate_id") WHERE "app"."application"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "application_active_in_group_uq" ON "app"."application" USING btree ("candidate_id","position_id") WHERE "app"."application"."deleted_at" IS NULL AND "app"."application"."stage" IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION');--> statement-breakpoint
CREATE INDEX "application_sourcer_idx" ON "app"."application" USING btree ("sourcer_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST,"candidate_id") WHERE "app"."application"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "candidate_vertical_activity_idx" ON "app"."candidate" USING btree ("vertical_id","last_activity_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "app"."candidate"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "candidate_sourcer_activity_idx" ON "app"."candidate" USING btree ("sourcer_id","last_activity_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "app"."candidate"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "candidate_owner_activity_idx" ON "app"."candidate" USING btree ("owner_id","last_activity_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "app"."candidate"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "candidate_search_name_idx" ON "app"."candidate" USING gin ("search_name" gin_trgm_ops) WHERE "app"."candidate"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "candidate_search_contacts_idx" ON "app"."candidate" USING gin ("search_contacts" gin_trgm_ops) WHERE "app"."candidate"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "candidate_deleted_idx" ON "app"."candidate" USING btree ("vertical_id","deleted_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "app"."candidate"."deleted_at" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_email_uq" ON "app"."candidate" USING btree ("email_normalized") WHERE "app"."candidate"."deleted_at" IS NULL AND "app"."candidate"."purged_at" IS NULL AND "app"."candidate"."email_normalized" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_phone_uq" ON "app"."candidate" USING btree ("phone_e164") WHERE "app"."candidate"."deleted_at" IS NULL AND "app"."candidate"."purged_at" IS NULL AND "app"."candidate"."phone_e164" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_telegram_uq" ON "app"."candidate" USING btree ("telegram_normalized") WHERE "app"."candidate"."deleted_at" IS NULL AND "app"."candidate"."purged_at" IS NULL AND "app"."candidate"."telegram_normalized" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_linkedin_uq" ON "app"."candidate" USING btree ("linkedin_normalized") WHERE "app"."candidate"."deleted_at" IS NULL AND "app"."candidate"."purged_at" IS NULL AND "app"."candidate"."linkedin_normalized" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "candidate_tags_idx" ON "app"."candidate" USING gin ("tags") WHERE "app"."candidate"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "candidate_merged_into_idx" ON "app"."candidate" USING btree ("merged_into_id") WHERE "app"."candidate"."merged_into_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "candidate_vertical_transfer_candidate_idx" ON "app"."candidate_vertical_transfer" USING btree ("candidate_id","transferred_at" DESC NULLS FIRST);--> statement-breakpoint
ALTER TABLE "app"."audit_log" ADD CONSTRAINT "audit_log_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "app"."candidate"("id") ON DELETE restrict ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "app"."audit_log" VALIDATE CONSTRAINT "audit_log_candidate_id_candidate_id_fk";--> statement-breakpoint
ALTER TABLE "app"."entity_event" ADD CONSTRAINT "entity_event_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "app"."candidate"("id") ON DELETE restrict ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "app"."entity_event" VALIDATE CONSTRAINT "entity_event_candidate_id_candidate_id_fk";--> statement-breakpoint
ALTER TABLE "app"."entity_event" ADD CONSTRAINT "entity_event_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."application"("id") ON DELETE restrict ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "app"."entity_event" VALIDATE CONSTRAINT "entity_event_application_id_application_id_fk";
--> statement-breakpoint
CREATE FUNCTION app.application_candidate_vertical() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $guard$
DECLARE
  candidate_vertical uuid;
  available boolean;
BEGIN
  -- FOR SHARE serialises with a transfer, delete, purge or merge; the definer is needed because a row lock requires UPDATE on candidate.
  SELECT c.vertical_id, num_nonnulls(c.deleted_at, c.purged_at, c.merged_into_id) = 0
  INTO candidate_vertical, available
  FROM app.candidate c WHERE c.id = NEW.candidate_id FOR SHARE;
  -- The vertical comes first: an unknown id and any foreign candidate answer alike.
  IF candidate_vertical IS DISTINCT FROM NEW.vertical_id THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CANDIDATE_VERTICAL_MISMATCH';
  END IF;
  IF NOT available THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CANDIDATE_NOT_AVAILABLE';
  END IF;
  RETURN NEW;
END
$guard$;
--> statement-breakpoint
CREATE TRIGGER application_candidate_vertical
BEFORE INSERT OR UPDATE OF candidate_id, vertical_id ON app.application
FOR EACH ROW EXECUTE FUNCTION app.application_candidate_vertical();
--> statement-breakpoint
CREATE FUNCTION app.candidate_vertical_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
BEGIN
  IF NEW.vertical_id IS DISTINCT FROM OLD.vertical_id AND EXISTS (
    SELECT FROM app.application a WHERE a.candidate_id = OLD.id AND a.deleted_at IS NULL
      AND a.stage IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CANDIDATE_HAS_ACTIVE_APPLICATIONS';
  END IF;
  RETURN NEW;
END
$guard$;
--> statement-breakpoint
CREATE TRIGGER candidate_vertical_guard
BEFORE UPDATE OF vertical_id ON app.candidate
FOR EACH ROW EXECUTE FUNCTION app.candidate_vertical_guard();
--> statement-breakpoint
CREATE TRIGGER candidate_vertical_transfer_append_only
BEFORE UPDATE OR DELETE ON app.candidate_vertical_transfer
FOR EACH ROW EXECUTE FUNCTION app.guard_append_only();
--> statement-breakpoint
CREATE TRIGGER candidate_vertical_transfer_no_truncate
BEFORE TRUNCATE ON app.candidate_vertical_transfer
FOR EACH STATEMENT EXECUTE FUNCTION app.guard_append_only();
--> statement-breakpoint
INSERT INTO app.rejection_reason (code, label_uk, requires_comment, is_system, sort_order) VALUES
  ('TL_DECLINED_PROFILE', 'Профіль не підійшов тімліду', false, true, 1),
  ('TL_INTERVIEW_FAILED', 'Співбесіду з тімлідом не пройдено', false, true, 2),
  ('POLYGRAPH_FAILED', 'Поліграф не пройдено', false, true, 3),
  ('OFFER_DECLINED_BY_CANDIDATE', 'Кандидат відхилив офер', false, true, 4),
  ('SALARY_MISMATCH', 'Невідповідність зарплатних очікувань', false, true, 5),
  ('CANDIDATE_UNRESPONSIVE', 'Кандидат не виходить на звʼязок', false, true, 6),
  ('DUPLICATE', 'Дублікат', false, true, 7),
  ('OTHER', 'Інше', true, true, 8);
--> statement-breakpoint
-- DG-20: the purge column list, mirrored by candidatePiiColumns.
COMMENT ON COLUMN app.candidate.full_name IS 'pii';
COMMENT ON COLUMN app.candidate.email IS 'pii';
COMMENT ON COLUMN app.candidate.email_normalized IS 'pii';
COMMENT ON COLUMN app.candidate.phone IS 'pii';
COMMENT ON COLUMN app.candidate.phone_e164 IS 'pii';
COMMENT ON COLUMN app.candidate.telegram IS 'pii';
COMMENT ON COLUMN app.candidate.telegram_normalized IS 'pii';
COMMENT ON COLUMN app.candidate.linkedin_url IS 'pii';
COMMENT ON COLUMN app.candidate.linkedin_normalized IS 'pii';
COMMENT ON COLUMN app.candidate.portfolio_urls IS 'pii';
COMMENT ON COLUMN app.candidate.location IS 'pii';
COMMENT ON COLUMN app.candidate.current_company IS 'pii';
COMMENT ON COLUMN app.candidate.current_title IS 'pii';
COMMENT ON COLUMN app.candidate.expected_salary_minor IS 'pii';
COMMENT ON COLUMN app.candidate.expected_salary_currency IS 'pii';
COMMENT ON COLUMN app.candidate.summary_doc IS 'pii';
COMMENT ON COLUMN app.candidate.tags IS 'pii';
COMMENT ON COLUMN app.candidate.former_employee_left_on IS 'pii';
COMMENT ON COLUMN app.candidate.photo_file_id IS 'pii';
COMMENT ON COLUMN app.candidate.search_name IS 'pii';
COMMENT ON COLUMN app.candidate.search_contacts IS 'pii';
COMMENT ON COLUMN app.candidate.delete_reason IS 'pii';
--> statement-breakpoint
REVOKE ALL ON app.rejection_reason, app.candidate, app.candidate_vertical_transfer, app.application FROM PUBLIC;
--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON app.rejection_reason, app.candidate, app.candidate_vertical_transfer, app.application FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON SEQUENCE app.candidate_public_no_seq FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON FUNCTION app.stage_rank(text), app.application_candidate_vertical(), app.candidate_vertical_guard() FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.stage_rank(text), app.application_candidate_vertical(), app.candidate_vertical_guard() FROM PUBLIC;
--> statement-breakpoint
-- Writers arrive with C2 (candidate), C4 (application, plus EXECUTE on stage_rank) and C7 (transfer, delete).
GRANT SELECT ON app.rejection_reason, app.candidate, app.candidate_vertical_transfer, app.application TO app_rw;
--> statement-breakpoint
SELECT pg_catalog.set_config('search_path', pg_catalog.current_setting('app.migration_search_path'), true);
-- Rollback (manual, before candidate rows matter): ALTER TABLE app.entity_event DROP CONSTRAINT entity_event_candidate_id_candidate_id_fk, DROP CONSTRAINT entity_event_application_id_application_id_fk; ALTER TABLE app.audit_log DROP CONSTRAINT audit_log_candidate_id_candidate_id_fk; DROP TABLE app.application, app.candidate_vertical_transfer, app.candidate, app.rejection_reason; DROP FUNCTION app.application_candidate_vertical(), app.candidate_vertical_guard(), app.stage_rank(text); DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1796045746100;
-- Rollback leaves candidate_id / application_id of append-only entity_event and audit_log rows pointing at dropped rows: VALIDATE CONSTRAINT then refuses to re-apply 0017. Roll back only while no such row exists, otherwise restore a backup.
