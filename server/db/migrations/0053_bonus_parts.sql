CREATE TABLE "app"."bonus_part" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"vertical_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"state" text NOT NULL,
	"expected_on" date NOT NULL,
	"earned_on" date,
	"recipient_id" uuid,
	"recipient_is_admin" boolean DEFAULT false NOT NULL,
	"cancelled_at" timestamp with time zone,
	"payout_month" date,
	"paid_at" timestamp with time zone,
	"paid_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bonus_part_application_kind_uq" UNIQUE("application_id","kind"),
	CONSTRAINT "bonus_part_kind_chk" CHECK ("app"."bonus_part"."kind" IN ('DAY_30','PASS')),
	CONSTRAINT "bonus_part_state_chk" CHECK ("app"."bonus_part"."state" IN ('PLANNED','EARNED','PAID','CANCELLED')),
	CONSTRAINT "bonus_part_amount_chk" CHECK ("app"."bonus_part"."amount_minor" > 0),
	CONSTRAINT "bonus_part_earned_chk" CHECK (("app"."bonus_part"."state" IN ('EARNED','PAID')) = ("app"."bonus_part"."earned_on" is not null)),
	CONSTRAINT "bonus_part_recipient_chk" CHECK (("app"."bonus_part"."state" = 'PLANNED') = ("app"."bonus_part"."recipient_id" is null)),
	CONSTRAINT "bonus_part_cancelled_chk" CHECK (("app"."bonus_part"."state" = 'CANCELLED') = ("app"."bonus_part"."cancelled_at" is not null)),
	CONSTRAINT "bonus_part_paid_chk" CHECK (("app"."bonus_part"."state" = 'PAID') = ("app"."bonus_part"."payout_month" is not null) and ("app"."bonus_part"."state" = 'PAID') = ("app"."bonus_part"."paid_at" is not null) and ("app"."bonus_part"."state" = 'PAID') = ("app"."bonus_part"."paid_by" is not null)),
	CONSTRAINT "bonus_part_payout_month_chk" CHECK (extract(day from "app"."bonus_part"."payout_month") = 1),
	CONSTRAINT "bonus_part_payer_chk" CHECK ("app"."bonus_part"."paid_by" is null or "app"."bonus_part"."paid_by" is distinct from "app"."bonus_part"."recipient_id")
);
--> statement-breakpoint
ALTER TABLE "app"."bonus_part" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."bonus_part" ADD CONSTRAINT "bonus_part_recipient_id_app_user_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."bonus_part" ADD CONSTRAINT "bonus_part_paid_by_app_user_id_fk" FOREIGN KEY ("paid_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."bonus_part" ADD CONSTRAINT "bonus_part_application_fk" FOREIGN KEY ("application_id","vertical_id") REFERENCES "app"."application"("id","vertical_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bonus_part_earned_idx" ON "app"."bonus_part" USING btree ("earned_on" DESC NULLS FIRST,"id") WHERE "app"."bonus_part"."state" = 'EARNED';--> statement-breakpoint
CREATE INDEX "bonus_part_paid_idx" ON "app"."bonus_part" USING btree ("payout_month" DESC NULLS FIRST,"id") WHERE "app"."bonus_part"."state" = 'PAID';--> statement-breakpoint
CREATE INDEX "bonus_part_recipient_idx" ON "app"."bonus_part" USING btree ("recipient_id","state","id");--> statement-breakpoint
CREATE INDEX "bonus_part_vertical_idx" ON "app"."bonus_part" USING btree ("vertical_id","state","id");--> statement-breakpoint
CREATE INDEX "bonus_part_planned_idx" ON "app"."bonus_part" USING btree ("expected_on","application_id") WHERE "app"."bonus_part"."state" = 'PLANNED';--> statement-breakpoint
CREATE INDEX "application_bonus_hiring_idx" ON "app"."application" USING btree ("id") WHERE "app"."application"."bonus_amount_minor" is not null AND "app"."application"."stage" IN ('OFFER','PROBATION','PROBATION_PASSED');--> statement-breakpoint
CREATE FUNCTION app.bonus_part_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
DECLARE
  terms record;
  amount bigint;
  earning boolean;
  facts record;
  today date := (now() AT TIME ZONE 'Europe/Kyiv')::date;
  due_on date;
  closed_on date;
  end_on date;
  earned_on date;
  recipient uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.state <> 'PLANNED' THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_PART_IMMUTABLE';
    END IF;
    RETURN OLD;
  END IF;
  earning := NEW.state = 'EARNED';
  IF TG_OP = 'UPDATE' THEN
    earning := earning AND OLD.state NOT IN ('EARNED', 'PAID');
  END IF;
  IF earning AND NEW.earned_on IS NOT NULL AND NEW.recipient_id IS NOT NULL THEN
    SELECT p.start_date, p.planned_end_date, p.actual_end_date, p.status, p.closed_at,
      a.owner_id, (a.bonus_fixed_at AT TIME ZONE 'Europe/Kyiv')::date AS fixed_on
    INTO facts
    FROM app.application a JOIN app.probation p ON p.application_id = a.id
    WHERE a.id = NEW.application_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_PART_EARNING';
    END IF;
    due_on := facts.start_date + 30;
    closed_on := coalesce((facts.closed_at AT TIME ZONE 'Europe/Kyiv')::date, today);
    end_on := coalesce(facts.actual_end_date, facts.planned_end_date);
    earned_on := greatest(CASE
      WHEN NEW.kind = 'DAY_30' THEN due_on
      WHEN end_on < due_on THEN greatest(closed_on, due_on)
      ELSE end_on
    END, facts.fixed_on);
    SELECT coalesce((
      SELECT (e.payload->>'from')::uuid FROM app.entity_event e
      WHERE e.application_id = NEW.application_id AND e.type = 'application.owner_reassigned'
        AND e.occurred_at >= ((earned_on + 1)::timestamp AT TIME ZONE 'Europe/Kyiv')
      ORDER BY e.occurred_at, e.id LIMIT 1
    ), facts.owner_id) INTO recipient;
    IF facts.fixed_on IS NULL OR NEW.earned_on IS DISTINCT FROM earned_on
       OR earned_on > today
       OR (CASE WHEN facts.status = 'PASSED' THEN today ELSE closed_on END) < due_on
       OR (NEW.kind = 'PASS' AND facts.status <> 'PASSED')
       OR NEW.recipient_id IS DISTINCT FROM recipient OR NEW.recipient_is_admin
       OR EXISTS (
         SELECT FROM app.user_role r WHERE r.user_id = recipient AND r.role = 'ADMIN'
       ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_PART_EARNING';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.kind = 'DAY_30' AND OLD.state = 'CANCELLED'
       AND OLD.recipient_is_admin
       AND (OLD.cancelled_at AT TIME ZONE 'Europe/Kyiv')::date >= due_on THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_PART_EARNING';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state = 'PAID' THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_PART_STATE';
    END IF;
  ELSE
    IF NEW.id <> OLD.id OR NEW.application_id <> OLD.application_id
       OR NEW.vertical_id <> OLD.vertical_id OR NEW.kind <> OLD.kind THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_PART_IMMUTABLE';
    END IF;
    IF NEW.state <> OLD.state AND NOT (
      (OLD.state = 'PLANNED' AND NEW.state IN ('EARNED', 'CANCELLED'))
      OR (OLD.state = 'CANCELLED' AND NEW.state IN ('PLANNED', 'EARNED'))
      OR (OLD.state = 'EARNED' AND NEW.state = 'PAID')
      OR (OLD.state = 'PAID' AND NEW.state = 'EARNED')
      OR (OLD.state = 'EARNED' AND NEW.state = 'PLANNED' AND OLD.kind = 'PASS' AND EXISTS (
        SELECT FROM app.probation p WHERE p.application_id = OLD.application_id AND p.status = 'ACTIVE'
      ))
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_PART_STATE';
    END IF;
    IF (OLD.state = 'PAID' AND NEW.state = 'PAID'
        AND to_jsonb(NEW) - 'updated_at' <> to_jsonb(OLD) - 'updated_at')
       OR (OLD.state = 'CANCELLED' AND NEW.state = 'CANCELLED' AND (
         NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
         OR NEW.recipient_is_admin <> OLD.recipient_is_admin
         OR NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at
       )) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_PART_IMMUTABLE';
    END IF;
    IF OLD.state IN ('EARNED', 'PAID') THEN
      IF NEW.amount_minor <> OLD.amount_minor OR (NEW.state <> 'PLANNED' AND (
        NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
        OR NEW.earned_on IS DISTINCT FROM OLD.earned_on
      )) THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_PART_IMMUTABLE';
      END IF;
      RETURN NEW;
    END IF;
  END IF;
  SELECT bonus_amount_minor, bonus_scheme INTO terms
  FROM app.application WHERE id = NEW.application_id;
  amount := CASE
    WHEN terms.bonus_scheme = 'FULL' AND NEW.kind = 'PASS' THEN terms.bonus_amount_minor
    WHEN terms.bonus_scheme = 'SPLIT_30_70' AND NEW.kind = 'DAY_30' THEN terms.bonus_amount_minor * 30 / 100
    WHEN terms.bonus_scheme = 'SPLIT_30_70' THEN terms.bonus_amount_minor - terms.bonus_amount_minor * 30 / 100
  END;
  IF TG_OP = 'UPDATE' AND NEW.state = 'CANCELLED' AND NEW.amount_minor = OLD.amount_minor THEN
    RETURN NEW;
  END IF;
  IF NEW.amount_minor IS DISTINCT FROM amount THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_PART_AMOUNT';
  END IF;
  RETURN NEW;
END
$guard$;--> statement-breakpoint
CREATE TRIGGER bonus_part_guard
BEFORE INSERT OR UPDATE OR DELETE ON app.bonus_part
FOR EACH ROW EXECUTE FUNCTION app.bonus_part_guard();--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.application_bonus_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
DECLARE
  setting record;
  target record;
  catalog record;
  amount bigint;
  moved boolean := false;
  unchanged boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    moved := NEW.vacancy_id IS DISTINCT FROM OLD.vacancy_id;
    unchanged := NEW.bonus_amount_minor IS NOT DISTINCT FROM OLD.bonus_amount_minor
      AND NEW.bonus_scheme IS NOT DISTINCT FROM OLD.bonus_scheme
      AND NEW.bonus_fixed_at IS NOT DISTINCT FROM OLD.bonus_fixed_at;
    IF unchanged AND NOT moved THEN
      RETURN NEW;
    END IF;
    IF unchanged AND EXISTS (
      SELECT FROM app.bonus_part p WHERE p.application_id = OLD.id AND p.state IN ('EARNED', 'PAID')
    ) THEN
      RETURN NEW;
    END IF;
    IF NOT unchanged AND EXISTS (
      SELECT FROM app.bonus_part p WHERE p.application_id = OLD.id AND p.state IN ('EARNED', 'PAID')
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_TERMS_IMMUTABLE';
    END IF;
  END IF;
  SELECT bonus_launched_at, bonus_launch_xid INTO setting
  FROM app.app_setting WHERE id = 1 FOR KEY SHARE;
  IF (TG_OP = 'INSERT' OR unchanged) AND setting.bonus_launched_at IS NULL AND NEW.bonus_fixed_at IS NULL THEN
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
REVOKE ALL ON app.bonus_part FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION app.bonus_part_guard() FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON app.bonus_part FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON FUNCTION app.bonus_part_guard() FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.bonus_part TO app_rw;--> statement-breakpoint
GRANT UPDATE ("state", "amount_minor", "expected_on", "earned_on", "recipient_id", "recipient_is_admin", "cancelled_at", "payout_month", "paid_at", "paid_by", "updated_at") ON app.bonus_part TO app_rw;
