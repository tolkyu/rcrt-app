CREATE TABLE "app"."vacancy_stage_count" (
	"vacancy_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "vacancy_stage_count_vacancy_id_stage_pk" PRIMARY KEY("vacancy_id","stage"),
	CONSTRAINT "vacancy_stage_count_stage_chk" CHECK ("app"."vacancy_stage_count"."stage" IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION','PROBATION_PASSED','REJECTED','WITHDRAWN','PROBATION_FAILED')),
	CONSTRAINT "vacancy_stage_count_count_chk" CHECK ("app"."vacancy_stage_count"."count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app"."vacancy_stage_count" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."vacancy_stage_count" ADD CONSTRAINT "vacancy_stage_count_vacancy_id_vacancy_id_fk" FOREIGN KEY ("vacancy_id") REFERENCES "app"."vacancy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
REVOKE ALL ON "app"."vacancy_stage_count" FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON app.vacancy_stage_count FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;--> statement-breakpoint
INSERT INTO "app"."vacancy_stage_count" ("vacancy_id", "stage", "count")
SELECT "vacancy_id", "stage", count(*)::integer FROM "app"."application" WHERE "deleted_at" IS NULL GROUP BY "vacancy_id", "stage";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "app"."vacancy_stage_count" TO app_rw;--> statement-breakpoint
GRANT INSERT ON "app"."application" TO app_rw;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "app"."stage_rank"(text) TO app_rw;--> statement-breakpoint
GRANT UPDATE ("last_activity_at") ON "app"."candidate" TO app_rw;
