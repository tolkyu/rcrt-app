ALTER TABLE "app"."file_object" DROP CONSTRAINT "file_object_bucket_chk";--> statement-breakpoint
ALTER TABLE "app"."file_object" DROP CONSTRAINT "file_object_size_chk";--> statement-breakpoint
ALTER TABLE "app"."file_object" DROP CONSTRAINT "file_object_mime_chk";--> statement-breakpoint
DROP INDEX "app"."file_object_cleanup_idx";--> statement-breakpoint
ALTER TABLE "app"."file_object" ADD COLUMN "expected_version" integer;--> statement-breakpoint
CREATE INDEX "file_object_cleanup_idx" ON "app"."file_object" USING btree ("status","created_at") WHERE "app"."file_object"."status" = 'PENDING' OR ("app"."file_object"."status" IN ('PURGED','REJECTED') AND "app"."file_object"."storage_deleted_at" IS NULL);--> statement-breakpoint
ALTER TABLE "app"."file_object" ADD CONSTRAINT "file_object_expected_version_chk" CHECK ("app"."file_object"."expected_version" IS NULL OR ("app"."file_object"."bucket" = 'photo' AND "app"."file_object"."expected_version" > 0));--> statement-breakpoint
ALTER TABLE "app"."file_object" ADD CONSTRAINT "file_object_bucket_chk" CHECK ("app"."file_object"."bucket" IN ('cv','polygraph','offer','attachment','photo'));--> statement-breakpoint
ALTER TABLE "app"."file_object" ADD CONSTRAINT "file_object_size_chk" CHECK ("app"."file_object"."size_bytes" > 0 AND "app"."file_object"."size_bytes" <= CASE "app"."file_object"."bucket" WHEN 'polygraph' THEN 15728640 WHEN 'offer' THEN 5242880 WHEN 'cv' THEN 10485760 WHEN 'attachment' THEN 10485760 WHEN 'photo' THEN 2097152 ELSE 0 END);--> statement-breakpoint
ALTER TABLE "app"."file_object" ADD CONSTRAINT "file_object_mime_chk" CHECK (("app"."file_object"."bucket" IN ('polygraph','offer') AND "app"."file_object"."mime_type" = 'application/pdf') OR ("app"."file_object"."bucket" IN ('cv','attachment') AND "app"."file_object"."mime_type" IN ('application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document')) OR ("app"."file_object"."bucket" = 'attachment' AND "app"."file_object"."mime_type" IN ('image/png','image/jpeg')) OR ("app"."file_object"."bucket" = 'photo' AND "app"."file_object"."mime_type" IN ('image/jpeg','image/png','image/webp')));
CREATE FUNCTION app.candidate_photo_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
BEGIN
  IF NOT EXISTS (
    SELECT FROM app.file_object f
    WHERE f.id = NEW.photo_file_id AND f.bucket = 'photo' AND f.owner_type = 'candidate'
      AND f.owner_id = NEW.id AND f.status = 'READY'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PHOTO_FILE_INVALID';
  END IF;
  RETURN NEW;
END
$guard$;
--> statement-breakpoint
CREATE TRIGGER candidate_photo_guard
BEFORE INSERT OR UPDATE OF photo_file_id ON app.candidate
FOR EACH ROW WHEN (NEW.photo_file_id IS NOT NULL) EXECUTE FUNCTION app.candidate_photo_guard();
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.candidate_photo_guard() FROM PUBLIC;
--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION app.candidate_photo_guard() FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;
--> statement-breakpoint
GRANT UPDATE ("photo_file_id") ON "app"."candidate" TO app_rw;
