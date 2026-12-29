ALTER TABLE "app"."app_setting" ADD COLUMN "bonus_launched_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."app_setting" ADD COLUMN "bonus_launch_xid" bigint;--> statement-breakpoint
ALTER TABLE "app"."application" ADD COLUMN "bonus_amount_minor" bigint;--> statement-breakpoint
ALTER TABLE "app"."application" ADD COLUMN "bonus_scheme" text;--> statement-breakpoint
ALTER TABLE "app"."application" ADD COLUMN "bonus_fixed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_bonus_amount_chk" CHECK ("app"."application"."bonus_amount_minor" > 0 and "app"."application"."bonus_amount_minor" % 100 = 0 and "app"."application"."bonus_amount_minor" <= 100000000);--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_bonus_scheme_chk" CHECK ("app"."application"."bonus_scheme" IN ('SPLIT_30_70','FULL'));--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_bonus_terms_chk" CHECK (("app"."application"."bonus_amount_minor" is null) = ("app"."application"."bonus_scheme" is null) and ("app"."application"."bonus_amount_minor" is null or "app"."application"."bonus_fixed_at" is not null));--> statement-breakpoint
INSERT INTO app.app_setting DEFAULT VALUES ON CONFLICT (id) DO NOTHING;--> statement-breakpoint
CREATE FUNCTION app.app_setting_bonus_launch_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.bonus_launched_at IS NOT NULL THEN
    IF NEW.bonus_launched_at IS DISTINCT FROM OLD.bonus_launched_at
       OR NEW.bonus_launch_xid IS DISTINCT FROM OLD.bonus_launch_xid THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_LAUNCH_IMMUTABLE';
    END IF;
    RETURN NEW;
  END IF;
  NEW.bonus_launch_xid := CASE WHEN NEW.bonus_launched_at IS NOT NULL
    THEN pg_current_xact_id()::text::bigint END;
  RETURN NEW;
END
$guard$;--> statement-breakpoint
CREATE TRIGGER app_setting_bonus_launch_guard
BEFORE INSERT OR UPDATE ON app.app_setting
FOR EACH ROW EXECUTE FUNCTION app.app_setting_bonus_launch_guard();--> statement-breakpoint
CREATE FUNCTION app.application_bonus_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
DECLARE
  setting record;
  target record;
  catalog record;
  amount bigint;
  moved boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.bonus_amount_minor IS NOT DISTINCT FROM OLD.bonus_amount_minor
       AND NEW.bonus_scheme IS NOT DISTINCT FROM OLD.bonus_scheme
       AND NEW.bonus_fixed_at IS NOT DISTINCT FROM OLD.bonus_fixed_at THEN
      RETURN NEW;
    END IF;
    moved := NEW.vacancy_id IS DISTINCT FROM OLD.vacancy_id;
  END IF;
  SELECT bonus_launched_at, bonus_launch_xid INTO setting
  FROM app.app_setting WHERE id = 1 FOR KEY SHARE;
  IF TG_OP = 'INSERT' AND setting.bonus_launched_at IS NULL AND NEW.bonus_fixed_at IS NULL THEN
    RETURN NEW;
  END IF;
  IF setting.bonus_launched_at IS NULL OR NEW.bonus_fixed_at IS NULL
     OR (TG_OP = 'UPDATE' AND NOT moved AND (
       OLD.bonus_fixed_at IS NOT NULL
       OR setting.bonus_launch_xid IS DISTINCT FROM pg_current_xact_id()::text::bigint
     )) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_TERMS_IMMUTABLE';
  END IF;
  SELECT position_id, bonus_override, bonus_amount_minor INTO target
  FROM app.vacancy WHERE id = NEW.vacancy_id FOR SHARE;
  SELECT bonus_amount_minor, bonus_scheme INTO catalog
  FROM app.position WHERE id = target.position_id FOR SHARE;
  amount := CASE WHEN target.bonus_override THEN target.bonus_amount_minor ELSE catalog.bonus_amount_minor END;
  IF catalog.bonus_scheme IS NULL THEN
    amount := NULL;
  END IF;
  IF NEW.bonus_amount_minor IS DISTINCT FROM amount
     OR NEW.bonus_scheme IS DISTINCT FROM (CASE WHEN amount IS NOT NULL THEN catalog.bonus_scheme END) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_TERMS_IMMUTABLE';
  END IF;
  RETURN NEW;
END
$guard$;--> statement-breakpoint
CREATE TRIGGER application_bonus_guard
BEFORE INSERT OR UPDATE ON app.application
FOR EACH ROW EXECUTE FUNCTION app.application_bonus_guard();--> statement-breakpoint
REVOKE ALL ON FUNCTION app.app_setting_bonus_launch_guard() FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION app.application_bonus_guard() FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION app.app_setting_bonus_launch_guard() FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON FUNCTION app.application_bonus_guard() FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;--> statement-breakpoint
GRANT UPDATE ("bonus_amount_minor", "bonus_scheme", "bonus_fixed_at") ON app.application TO app_rw;
