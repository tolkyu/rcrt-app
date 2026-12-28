CREATE FUNCTION app.application_closed_stage_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
BEGIN
  IF NEW.stage = OLD.stage
     AND NEW.closed_from_stage IS NOT DISTINCT FROM OLD.closed_from_stage THEN
    RETURN NEW;
  END IF;
  IF NEW.closed_at IS NULL AND NEW.closed_from_stage IS NULL THEN
    IF OLD.stage = 'REJECTED'
       AND NEW.stage IS NOT DISTINCT FROM OLD.closed_from_stage
       AND NEW.stage IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER') THEN
      RETURN NEW;
    END IF;
    IF OLD.stage IN ('PROBATION_PASSED','PROBATION_FAILED') AND NEW.stage = 'PROBATION' THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'APPLICATION_STAGE_CLOSED';
END
$guard$;--> statement-breakpoint
CREATE TRIGGER application_closed_stage_guard
BEFORE UPDATE OF stage, closed_from_stage ON app.application
FOR EACH ROW
WHEN (OLD.stage IN ('REJECTED','WITHDRAWN','PROBATION_PASSED','PROBATION_FAILED'))
EXECUTE FUNCTION app.application_closed_stage_guard();--> statement-breakpoint
REVOKE ALL ON FUNCTION app.application_closed_stage_guard() FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION app.application_closed_stage_guard() FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;
