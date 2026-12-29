CREATE TABLE "app"."bonus_change" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vertical_id" uuid NOT NULL,
	"position_id" uuid,
	"vacancy_id" uuid,
	"mode" text NOT NULL,
	"amount_minor" bigint,
	"scheme" text,
	"base_override" boolean NOT NULL,
	"base_amount_minor" bigint,
	"base_scheme" text,
	"reason" text NOT NULL,
	"corrects_id" uuid,
	"status" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decline_reason" text,
	CONSTRAINT "bonus_change_id_vacancy_uq" UNIQUE("id","vacancy_id"),
	CONSTRAINT "bonus_change_target_chk" CHECK (num_nonnulls("app"."bonus_change"."position_id", "app"."bonus_change"."vacancy_id") = 1),
	CONSTRAINT "bonus_change_mode_chk" CHECK ("app"."bonus_change"."mode" IN ('SET','REMOVE','INHERIT') and ("app"."bonus_change"."mode" <> 'INHERIT' or "app"."bonus_change"."vacancy_id" is not null)),
	CONSTRAINT "bonus_change_set_amount_chk" CHECK (("app"."bonus_change"."mode" = 'SET') = ("app"."bonus_change"."amount_minor" is not null)),
	CONSTRAINT "bonus_change_amount_chk" CHECK ("app"."bonus_change"."amount_minor" > 0 and "app"."bonus_change"."amount_minor" % 100 = 0 and "app"."bonus_change"."amount_minor" <= 100000000),
	CONSTRAINT "bonus_change_base_amount_chk" CHECK ("app"."bonus_change"."base_amount_minor" > 0 and "app"."bonus_change"."base_amount_minor" % 100 = 0 and "app"."bonus_change"."base_amount_minor" <= 100000000),
	CONSTRAINT "bonus_change_scheme_chk" CHECK ("app"."bonus_change"."scheme" is null or ("app"."bonus_change"."scheme" IN ('SPLIT_30_70','FULL') and "app"."bonus_change"."position_id" is not null)),
	CONSTRAINT "bonus_change_base_scheme_chk" CHECK ("app"."bonus_change"."base_scheme" IN ('SPLIT_30_70','FULL')),
	CONSTRAINT "bonus_change_reason_chk" CHECK (length(trim("app"."bonus_change"."reason")) > 0 and length("app"."bonus_change"."reason") <= 500),
	CONSTRAINT "bonus_change_corrects_chk" CHECK ("app"."bonus_change"."corrects_id" is null or ("app"."bonus_change"."vacancy_id" is not null and "app"."bonus_change"."corrects_id" <> "app"."bonus_change"."id")),
	CONSTRAINT "bonus_change_decline_reason_chk" CHECK (length(trim("app"."bonus_change"."decline_reason")) > 0 and length("app"."bonus_change"."decline_reason") <= 500),
	CONSTRAINT "bonus_change_status_chk" CHECK ("app"."bonus_change"."status" IN ('PENDING','APPROVED','DECLINED','WITHDRAWN','SUPERSEDED')),
	CONSTRAINT "bonus_change_decided_chk" CHECK (("app"."bonus_change"."status" = 'PENDING') = ("app"."bonus_change"."decided_by" is null) and ("app"."bonus_change"."status" = 'PENDING') = ("app"."bonus_change"."decided_at" is null)),
	CONSTRAINT "bonus_change_decline_chk" CHECK (("app"."bonus_change"."status" = 'DECLINED') = ("app"."bonus_change"."decline_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "app"."bonus_change" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."position" ADD COLUMN "bonus_amount_minor" bigint;--> statement-breakpoint
ALTER TABLE "app"."position" ADD COLUMN "bonus_scheme" text;--> statement-breakpoint
ALTER TABLE "app"."vacancy" ADD COLUMN "bonus_override" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."vacancy" ADD COLUMN "bonus_amount_minor" bigint;--> statement-breakpoint
ALTER TABLE "app"."bonus_change" ADD CONSTRAINT "bonus_change_requested_by_app_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."bonus_change" ADD CONSTRAINT "bonus_change_decided_by_app_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."bonus_change" ADD CONSTRAINT "bonus_change_position_fk" FOREIGN KEY ("position_id","vertical_id") REFERENCES "app"."position"("id","vertical_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."bonus_change" ADD CONSTRAINT "bonus_change_vacancy_fk" FOREIGN KEY ("vacancy_id","vertical_id") REFERENCES "app"."vacancy"("id","vertical_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."bonus_change" ADD CONSTRAINT "bonus_change_corrects_fk" FOREIGN KEY ("corrects_id","vacancy_id") REFERENCES "app"."bonus_change"("id","vacancy_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bonus_change_position_pending_uq" ON "app"."bonus_change" USING btree ("position_id") WHERE "app"."bonus_change"."status" = 'PENDING';--> statement-breakpoint
CREATE UNIQUE INDEX "bonus_change_vacancy_pending_uq" ON "app"."bonus_change" USING btree ("vacancy_id") WHERE "app"."bonus_change"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "bonus_change_vacancy_approved_idx" ON "app"."bonus_change" USING btree ("vacancy_id","decided_at" DESC NULLS LAST) WHERE "app"."bonus_change"."status" = 'APPROVED';--> statement-breakpoint
CREATE INDEX "bonus_change_pending_idx" ON "app"."bonus_change" USING btree ("requested_at" DESC NULLS LAST,"id") WHERE "app"."bonus_change"."status" = 'PENDING';--> statement-breakpoint
ALTER TABLE "app"."position" ADD CONSTRAINT "position_bonus_amount_chk" CHECK ("app"."position"."bonus_amount_minor" > 0 and "app"."position"."bonus_amount_minor" % 100 = 0 and "app"."position"."bonus_amount_minor" <= 100000000);--> statement-breakpoint
ALTER TABLE "app"."position" ADD CONSTRAINT "position_bonus_scheme_chk" CHECK ("app"."position"."bonus_scheme" IN ('SPLIT_30_70','FULL'));--> statement-breakpoint
ALTER TABLE "app"."position" ADD CONSTRAINT "position_bonus_scheme_required_chk" CHECK ("app"."position"."bonus_amount_minor" is null or "app"."position"."bonus_scheme" is not null);--> statement-breakpoint
ALTER TABLE "app"."vacancy" ADD CONSTRAINT "vacancy_bonus_amount_chk" CHECK ("app"."vacancy"."bonus_amount_minor" > 0 and "app"."vacancy"."bonus_amount_minor" % 100 = 0 and "app"."vacancy"."bonus_amount_minor" <= 100000000);--> statement-breakpoint
ALTER TABLE "app"."vacancy" ADD CONSTRAINT "vacancy_bonus_override_chk" CHECK ("app"."vacancy"."bonus_amount_minor" is null or "app"."vacancy"."bonus_override");--> statement-breakpoint
CREATE FUNCTION app.bonus_change_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
DECLARE decision text[] := ARRAY['status', 'scheme', 'decided_by', 'decided_at', 'decline_reason'];
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'PENDING'
     OR to_jsonb(NEW) - decision <> to_jsonb(OLD) - decision THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_CHANGE_IMMUTABLE';
  END IF;
  RETURN NEW;
END
$guard$;--> statement-breakpoint
CREATE TRIGGER bonus_change_append_only
BEFORE UPDATE OR DELETE ON app.bonus_change
FOR EACH ROW EXECUTE FUNCTION app.bonus_change_guard();--> statement-breakpoint
CREATE FUNCTION app.bonus_change_decided_at_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
BEGIN
  IF NEW.decided_at < now() - interval '1 day' OR NEW.decided_at > now() + interval '5 minutes' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BONUS_CHANGE_DECIDED_AT';
  END IF;
  RETURN NEW;
END
$guard$;--> statement-breakpoint
CREATE TRIGGER bonus_change_decided_at_now
BEFORE INSERT OR UPDATE ON app.bonus_change
FOR EACH ROW EXECUTE FUNCTION app.bonus_change_decided_at_guard();--> statement-breakpoint
REVOKE ALL ON FUNCTION app.bonus_change_decided_at_guard() FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON app.bonus_change FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION app.bonus_change_guard() FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON app.bonus_change FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON FUNCTION app.bonus_change_guard() FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON FUNCTION app.bonus_change_decided_at_guard() FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;--> statement-breakpoint
GRANT SELECT, INSERT ON app.bonus_change TO app_rw;--> statement-breakpoint
GRANT UPDATE ("status", "scheme", "decided_by", "decided_at", "decline_reason") ON app.bonus_change TO app_rw;--> statement-breakpoint
GRANT UPDATE ("bonus_amount_minor", "bonus_scheme") ON app.position TO app_rw;--> statement-breakpoint
GRANT UPDATE ("bonus_override", "bonus_amount_minor") ON app.vacancy TO app_rw;
