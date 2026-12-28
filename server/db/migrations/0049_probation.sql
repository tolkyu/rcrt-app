CREATE TABLE "app"."probation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"offer_id" uuid,
	"start_date" date NOT NULL,
	"probation_days" smallint NOT NULL,
	"planned_end_date" date NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"actual_end_date" date,
	"passed_by_override" boolean DEFAULT false NOT NULL,
	"fail_reason_code" text,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "probation_application_uq" UNIQUE("application_id"),
	CONSTRAINT "probation_days_chk" CHECK ("app"."probation"."probation_days" BETWEEN 30 AND 90),
	CONSTRAINT "probation_planned_end_chk" CHECK ("app"."probation"."planned_end_date" = "app"."probation"."start_date" + "app"."probation"."probation_days" - 1),
	CONSTRAINT "probation_status_chk" CHECK ("app"."probation"."status" IN ('ACTIVE','PASSED','FAILED')),
	CONSTRAINT "probation_closed_chk" CHECK (("app"."probation"."status" = 'ACTIVE') = ("app"."probation"."actual_end_date" IS NULL) AND ("app"."probation"."status" = 'ACTIVE') = ("app"."probation"."closed_at" IS NULL) AND ("app"."probation"."status" = 'ACTIVE') = ("app"."probation"."closed_by" IS NULL)),
	CONSTRAINT "probation_actual_end_chk" CHECK ("app"."probation"."actual_end_date" BETWEEN "app"."probation"."start_date" AND "app"."probation"."planned_end_date"),
	CONSTRAINT "probation_fail_reason_chk" CHECK (("app"."probation"."status" = 'FAILED') = ("app"."probation"."fail_reason_code" IS NOT NULL)),
	CONSTRAINT "probation_override_chk" CHECK (NOT "app"."probation"."passed_by_override" OR "app"."probation"."status" = 'PASSED')
);
--> statement-breakpoint
ALTER TABLE "app"."probation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."rejection_reason" ADD COLUMN "offered_in_probation" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."probation" ADD CONSTRAINT "probation_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."application"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."probation" ADD CONSTRAINT "probation_offer_id_offer_id_fk" FOREIGN KEY ("offer_id") REFERENCES "app"."offer"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."probation" ADD CONSTRAINT "probation_fail_reason_code_rejection_reason_code_fk" FOREIGN KEY ("fail_reason_code") REFERENCES "app"."rejection_reason"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."probation" ADD CONSTRAINT "probation_closed_by_app_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."probation" ADD CONSTRAINT "probation_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "probation_active_end_idx" ON "app"."probation" USING btree ("planned_end_date","application_id") WHERE "app"."probation"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "probation_failed_closed_idx" ON "app"."probation" USING btree ("closed_at","application_id") WHERE "app"."probation"."status" = 'FAILED';--> statement-breakpoint
CREATE FUNCTION app.probation_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PROBATION_IMMUTABLE';
  END IF;
  IF NEW.start_date > OLD.start_date
     OR NEW.planned_end_date > OLD.planned_end_date
     OR NEW.probation_days <> OLD.probation_days THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PROBATION_EXTENSION_FORBIDDEN';
  END IF;
  IF NEW.application_id <> OLD.application_id
     OR NEW.offer_id IS DISTINCT FROM OLD.offer_id
     OR (NEW.start_date <> OLD.start_date AND NOT (OLD.status = 'ACTIVE' AND NEW.status = 'ACTIVE'))
     OR (OLD.status <> 'ACTIVE' AND NEW.status <> 'ACTIVE') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PROBATION_IMMUTABLE';
  END IF;
  RETURN NEW;
END
$guard$;--> statement-breakpoint
CREATE TRIGGER probation_no_extension
BEFORE UPDATE OR DELETE ON app.probation
FOR EACH ROW EXECUTE FUNCTION app.probation_guard();--> statement-breakpoint
REVOKE ALL ON app.probation FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION app.probation_guard() FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON app.probation FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON FUNCTION app.probation_guard() FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;--> statement-breakpoint
GRANT SELECT, INSERT ON app.probation TO app_rw;--> statement-breakpoint
GRANT UPDATE ("start_date", "planned_end_date", "status", "actual_end_date", "passed_by_override", "fail_reason_code", "closed_at", "closed_by", "updated_at") ON app.probation TO app_rw;--> statement-breakpoint
UPDATE app.rejection_reason SET offered_in_probation = true, sort_order = 100 WHERE code = 'OTHER';--> statement-breakpoint
INSERT INTO app.rejection_reason (code, label_uk, requires_comment, is_system, offered_in_form, offered_in_probation, sort_order) VALUES
  ('FIRST_DAY_NO_SHOW', 'Не вийшов на роботу', false, true, false, false, 10),
  ('PROBATION_REQUIREMENTS_NOT_MET', 'Не відповідає вимогам', false, false, false, true, 11),
  ('PROBATION_DISCIPLINE', 'Порушення дисципліни', false, false, false, true, 12),
  ('LEFT_VOLUNTARILY', 'Звільнився за власним бажанням', false, true, false, true, 13);--> statement-breakpoint
INSERT INTO app.probation (application_id, offer_id, start_date, probation_days, planned_end_date, created_by)
SELECT a.id, o.id, d.start_date, d.days, d.start_date + d.days - 1, a.owner_id
FROM app.application a
JOIN app.vacancy v ON v.id = a.vacancy_id
LEFT JOIN app.offer o ON o.application_id = a.id AND o.status = 'ACCEPTED'
CROSS JOIN LATERAL (
  SELECT (a.stage_entered_at AT TIME ZONE 'Europe/Kyiv')::date AS start_date,
    coalesce(o.probation_days, v.probation_days)::int AS days
) d
WHERE a.stage = 'PROBATION';
