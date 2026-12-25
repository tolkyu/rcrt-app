CREATE TABLE "app"."polygraph" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"attempt_no" smallint NOT NULL,
	"status" text DEFAULT 'UNASSIGNED' NOT NULL,
	"hr_user_id" uuid,
	"location_id" uuid,
	"city" text,
	"address" text,
	"directions" text,
	"scheduled_at" timestamp with time zone,
	"rescheduled_at" timestamp with time zone,
	"no_show_comment" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_comment" text,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "polygraph_attempt_uq" UNIQUE("application_id","attempt_no"),
	CONSTRAINT "polygraph_attempt_chk" CHECK ("app"."polygraph"."attempt_no" > 0),
	CONSTRAINT "polygraph_status_chk" CHECK ("app"."polygraph"."status" IN ('UNASSIGNED','ASSIGNED','SCHEDULED','NO_SHOW','PENDING_REVIEW','RESULT_RETURNED','PASSED','FAILED','NOT_CONFIRMED','CANCELLED')),
	CONSTRAINT "polygraph_hr_chk" CHECK ("app"."polygraph"."status" IN ('UNASSIGNED','CANCELLED') OR "app"."polygraph"."hr_user_id" IS NOT NULL),
	CONSTRAINT "polygraph_scheduled_chk" CHECK ("app"."polygraph"."status" IN ('UNASSIGNED','ASSIGNED','CANCELLED') OR "app"."polygraph"."scheduled_at" IS NOT NULL),
	CONSTRAINT "polygraph_place_chk" CHECK ("app"."polygraph"."status" NOT IN ('SCHEDULED','NO_SHOW','PENDING_REVIEW','RESULT_RETURNED') OR ("app"."polygraph"."city" IS NOT NULL AND "app"."polygraph"."address" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "app"."polygraph" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."polygraph_location" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"address" text NOT NULL,
	"directions" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "polygraph_location_version_chk" CHECK ("app"."polygraph_location"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "app"."polygraph_location" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."polygraph_result" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"polygraph_id" uuid NOT NULL,
	"revision_no" smallint NOT NULL,
	"outcome" text NOT NULL,
	"comment" text,
	"file_id" uuid NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"returned_by" uuid,
	"returned_at" timestamp with time zone,
	"return_comment" text,
	CONSTRAINT "polygraph_result_revision_uq" UNIQUE("polygraph_id","revision_no"),
	CONSTRAINT "polygraph_result_revision_chk" CHECK ("app"."polygraph_result"."revision_no" > 0),
	CONSTRAINT "polygraph_result_outcome_chk" CHECK ("app"."polygraph_result"."outcome" IN ('PASS','FAIL')),
	CONSTRAINT "polygraph_result_returned_chk" CHECK (("app"."polygraph_result"."returned_at" IS NULL) = ("app"."polygraph_result"."returned_by" IS NULL) AND ("app"."polygraph_result"."return_comment" IS NULL OR "app"."polygraph_result"."returned_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "app"."polygraph_result" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."polygraph" ADD CONSTRAINT "polygraph_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."application"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."polygraph" ADD CONSTRAINT "polygraph_hr_user_id_app_user_id_fk" FOREIGN KEY ("hr_user_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."polygraph" ADD CONSTRAINT "polygraph_location_id_polygraph_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "app"."polygraph_location"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."polygraph" ADD CONSTRAINT "polygraph_reviewed_by_app_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."polygraph_result" ADD CONSTRAINT "polygraph_result_polygraph_id_polygraph_id_fk" FOREIGN KEY ("polygraph_id") REFERENCES "app"."polygraph"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."polygraph_result" ADD CONSTRAINT "polygraph_result_file_id_file_object_id_fk" FOREIGN KEY ("file_id") REFERENCES "app"."file_object"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."polygraph_result" ADD CONSTRAINT "polygraph_result_recorded_by_app_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."polygraph_result" ADD CONSTRAINT "polygraph_result_returned_by_app_user_id_fk" FOREIGN KEY ("returned_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "polygraph_one_open_attempt_uq" ON "app"."polygraph" USING btree ("application_id") WHERE "app"."polygraph"."status" IN ('UNASSIGNED','ASSIGNED','SCHEDULED','NO_SHOW','PENDING_REVIEW','RESULT_RETURNED');--> statement-breakpoint
CREATE INDEX "polygraph_open_hr_idx" ON "app"."polygraph" USING btree ("hr_user_id") WHERE "app"."polygraph"."status" IN ('UNASSIGNED','ASSIGNED','SCHEDULED','NO_SHOW','PENDING_REVIEW','RESULT_RETURNED');--> statement-breakpoint
CREATE INDEX "polygraph_open_status_idx" ON "app"."polygraph" USING btree ("status") WHERE "app"."polygraph"."status" IN ('UNASSIGNED','ASSIGNED','SCHEDULED','NO_SHOW','PENDING_REVIEW','RESULT_RETURNED');--> statement-breakpoint
CREATE INDEX "polygraph_scheduled_idx" ON "app"."polygraph" USING btree ("scheduled_at") WHERE "app"."polygraph"."scheduled_at" IS NOT NULL AND "app"."polygraph"."status" <> 'CANCELLED';--> statement-breakpoint
CREATE UNIQUE INDEX "polygraph_location_name_uq" ON "app"."polygraph_location" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "polygraph_result_file_idx" ON "app"."polygraph_result" USING btree ("file_id");--> statement-breakpoint
CREATE FUNCTION app.guard_polygraph_closed() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
BEGIN
  IF EXISTS (
    SELECT FROM jsonb_each(to_jsonb(NEW)) n
    WHERE n.value IS DISTINCT FROM to_jsonb(OLD) -> n.key
      AND NOT (n.value = 'null'::jsonb
        AND n.key IN ('city', 'address', 'directions', 'no_show_comment', 'review_comment'))
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'POLYGRAPH_ATTEMPT_CLOSED';
  END IF;
  RETURN NEW;
END
$guard$;--> statement-breakpoint
CREATE TRIGGER polygraph_closed_immutable
BEFORE UPDATE ON app.polygraph
FOR EACH ROW WHEN (OLD.status IN ('PASSED', 'FAILED', 'NOT_CONFIRMED', 'CANCELLED'))
EXECUTE FUNCTION app.guard_polygraph_closed();--> statement-breakpoint
REVOKE ALL ON app.polygraph, app.polygraph_result, app.polygraph_location FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION app.guard_polygraph_closed() FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON app.polygraph, app.polygraph_result, app.polygraph_location FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON FUNCTION app.guard_polygraph_closed() FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;--> statement-breakpoint
GRANT SELECT, INSERT ON app.polygraph, app.polygraph_result, app.polygraph_location TO app_rw;--> statement-breakpoint
GRANT UPDATE ("status", "hr_user_id", "location_id", "city", "address", "directions", "scheduled_at", "rescheduled_at", "no_show_comment", "reviewed_by", "reviewed_at", "review_comment", "cancelled_at", "updated_at") ON app.polygraph TO app_rw;--> statement-breakpoint
GRANT UPDATE ("returned_by", "returned_at", "return_comment") ON app.polygraph_result TO app_rw;--> statement-breakpoint
GRANT UPDATE ("name", "city", "address", "directions", "is_active", "version", "updated_at") ON app.polygraph_location TO app_rw;--> statement-breakpoint
COMMENT ON COLUMN app.polygraph.city IS 'pii';--> statement-breakpoint
COMMENT ON COLUMN app.polygraph.address IS 'pii';--> statement-breakpoint
COMMENT ON COLUMN app.polygraph.directions IS 'pii';--> statement-breakpoint
COMMENT ON COLUMN app.polygraph.no_show_comment IS 'pii';--> statement-breakpoint
COMMENT ON COLUMN app.polygraph.review_comment IS 'pii';--> statement-breakpoint
COMMENT ON COLUMN app.polygraph_result.comment IS 'pii';--> statement-breakpoint
COMMENT ON COLUMN app.polygraph_result.return_comment IS 'pii';--> statement-breakpoint
INSERT INTO app.polygraph (application_id, attempt_no, created_at, updated_at)
SELECT id, 1, stage_entered_at, stage_entered_at FROM app.application
WHERE stage = 'POLYGRAPH' AND deleted_at IS NULL;