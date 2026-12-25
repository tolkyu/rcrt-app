CREATE TABLE "app"."comment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	CONSTRAINT "comment_version_chk" CHECK ("app"."comment"."version" > 0),
	CONSTRAINT "comment_soft_delete_chk" CHECK (("app"."comment"."deleted_at" IS NULL) = ("app"."comment"."deleted_by" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "app"."comment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."comment_mention" (
	"comment_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"added_at" timestamp with time zone NOT NULL,
	CONSTRAINT "comment_mention_comment_id_user_id_pk" PRIMARY KEY("comment_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "app"."comment_mention" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."comment_revision" (
	"comment_id" uuid NOT NULL,
	"revision_no" integer NOT NULL,
	"body" text,
	"written_at" timestamp with time zone NOT NULL,
	"purged_at" timestamp with time zone,
	CONSTRAINT "comment_revision_comment_id_revision_no_pk" PRIMARY KEY("comment_id","revision_no"),
	CONSTRAINT "comment_revision_no_chk" CHECK ("app"."comment_revision"."revision_no" > 0),
	CONSTRAINT "comment_revision_purged_chk" CHECK (("app"."comment_revision"."body" IS NULL) = ("app"."comment_revision"."purged_at" IS NOT NULL)),
	CONSTRAINT "comment_revision_body_chk" CHECK ("app"."comment_revision"."body" IS NULL OR length("app"."comment_revision"."body") BETWEEN 1 AND 2000)
);
--> statement-breakpoint
ALTER TABLE "app"."comment_revision" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."private_note" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"body" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"purged_at" timestamp with time zone,
	CONSTRAINT "private_note_version_chk" CHECK ("app"."private_note"."version" > 0),
	CONSTRAINT "private_note_purged_chk" CHECK (("app"."private_note"."body" IS NULL) = ("app"."private_note"."purged_at" IS NOT NULL)),
	CONSTRAINT "private_note_body_chk" CHECK ("app"."private_note"."body" IS NULL OR length("app"."private_note"."body") BETWEEN 1 AND 2000)
);
--> statement-breakpoint
ALTER TABLE "app"."private_note" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."comment" ADD CONSTRAINT "comment_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."application"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."comment" ADD CONSTRAINT "comment_author_id_app_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."comment" ADD CONSTRAINT "comment_deleted_by_app_user_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."comment_mention" ADD CONSTRAINT "comment_mention_comment_id_comment_id_fk" FOREIGN KEY ("comment_id") REFERENCES "app"."comment"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."comment_mention" ADD CONSTRAINT "comment_mention_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."comment_revision" ADD CONSTRAINT "comment_revision_comment_id_comment_id_fk" FOREIGN KEY ("comment_id") REFERENCES "app"."comment"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."private_note" ADD CONSTRAINT "private_note_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "app"."candidate"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."private_note" ADD CONSTRAINT "private_note_author_id_app_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comment_application_idx" ON "app"."comment" USING btree ("application_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "comment_mention_user_idx" ON "app"."comment_mention" USING btree ("user_id","added_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "private_note_author_idx" ON "app"."private_note" USING btree ("author_id","candidate_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "app"."private_note"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "private_note_candidate_idx" ON "app"."private_note" USING btree ("candidate_id");--> statement-breakpoint
REVOKE ALL ON "app"."comment", "app"."comment_revision", "app"."comment_mention", "app"."private_note" FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON app.comment, app.comment_revision, app.comment_mention, app.private_note FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;--> statement-breakpoint
GRANT SELECT, INSERT ON "app"."comment", "app"."comment_revision", "app"."comment_mention", "app"."private_note" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("version", "deleted_at", "deleted_by") ON "app"."comment" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("candidate_id", "body", "version", "updated_at", "deleted_at") ON "app"."private_note" TO app_rw;--> statement-breakpoint
COMMENT ON COLUMN app.comment_revision.body IS 'pii';--> statement-breakpoint
COMMENT ON COLUMN app.private_note.body IS 'pii';