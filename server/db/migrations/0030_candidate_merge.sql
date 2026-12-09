GRANT UPDATE ("merged_into_id", "deleted_at", "deleted_by", "delete_reason") ON "app"."candidate" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("candidate_id", "version", "updated_at") ON "app"."application" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("candidate_id", "version") ON "app"."candidate_file" TO app_rw;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.application_candidate_vertical() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $guard$
DECLARE
  candidate_vertical uuid;
  available boolean;
  closed_move boolean;
BEGIN
  SELECT c.vertical_id, num_nonnulls(c.deleted_at, c.purged_at, c.merged_into_id) = 0
  INTO candidate_vertical, available
  FROM app.candidate c WHERE c.id = NEW.candidate_id FOR SHARE;
  closed_move := TG_OP = 'UPDATE'
    AND NEW.candidate_id IS DISTINCT FROM OLD.candidate_id
    AND NEW.vertical_id = OLD.vertical_id
    AND NEW.stage NOT IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION');
  IF candidate_vertical IS DISTINCT FROM NEW.vertical_id AND NOT closed_move THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CANDIDATE_VERTICAL_MISMATCH';
  END IF;
  IF NOT available THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CANDIDATE_NOT_AVAILABLE';
  END IF;
  RETURN NEW;
END
$guard$;
