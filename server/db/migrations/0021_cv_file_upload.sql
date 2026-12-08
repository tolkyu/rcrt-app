CREATE TABLE "app"."candidate_file" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"file_object_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"version" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	"delete_reason" text,
	CONSTRAINT "candidate_file_object_uq" UNIQUE("file_object_id"),
	CONSTRAINT "candidate_file_version_uq" UNIQUE("candidate_id","kind","version"),
	CONSTRAINT "candidate_file_version_chk" CHECK ("app"."candidate_file"."version" > 0),
	CONSTRAINT "candidate_file_soft_delete_chk" CHECK (("app"."candidate_file"."deleted_at" IS NULL) = ("app"."candidate_file"."deleted_by" IS NULL) AND ("app"."candidate_file"."deleted_at" IS NULL OR length(trim(coalesce("app"."candidate_file"."delete_reason", ''))) > 0) AND ("app"."candidate_file"."kind" <> 'CV' OR "app"."candidate_file"."deleted_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "app"."candidate_file" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."candidate_file" ADD CONSTRAINT "candidate_file_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "app"."candidate"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate_file" ADD CONSTRAINT "candidate_file_file_object_id_file_object_id_fk" FOREIGN KEY ("file_object_id") REFERENCES "app"."file_object"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate_file" ADD CONSTRAINT "candidate_file_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."candidate_file" ADD CONSTRAINT "candidate_file_deleted_by_app_user_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "candidate_file_candidate_idx" ON "app"."candidate_file" USING btree ("candidate_id","created_at" DESC NULLS FIRST) WHERE "app"."candidate_file"."deleted_at" IS NULL;
--> statement-breakpoint
REVOKE ALL ON "app"."candidate_file" FROM PUBLIC;
--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON "app"."candidate_file" FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;
--> statement-breakpoint
GRANT SELECT, INSERT ON "app"."candidate_file" TO app_rw;
