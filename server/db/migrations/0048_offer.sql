CREATE TABLE "app"."offer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"version_no" smallint NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"salary_amount_minor" bigint,
	"salary_currency" char(3) NOT NULL,
	"gross_net" text NOT NULL,
	"pay_period" text NOT NULL,
	"start_date" date NOT NULL,
	"probation_days" smallint NOT NULL,
	"additional_terms" text,
	"letter_file_id" uuid,
	"template_id" uuid,
	"template_version" integer,
	"signer_id" uuid,
	"signer_name" text,
	"prepared_by" uuid,
	"prepared_at" timestamp with time zone,
	"letter_date" date,
	"validity_days" smallint,
	"valid_through" date,
	"valid_until" timestamp with time zone,
	"sent_by" uuid,
	"sent_at" timestamp with time zone,
	"answered_on" date,
	"confirmed_start_date" date,
	"accepted_at" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"decline_reason_code" text,
	"decline_comment" text,
	"outcome_recorded_by" uuid,
	"expired_at" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"superseded_by" uuid,
	"superseded_cause" text,
	"superseded_comment" text,
	"purged_at" timestamp with time zone,
	CONSTRAINT "offer_application_version_uq" UNIQUE("application_id","version_no"),
	CONSTRAINT "offer_status_chk" CHECK ("app"."offer"."status" IN ('DRAFT','SENT','ACCEPTED','DECLINED','EXPIRED','SUPERSEDED')),
	CONSTRAINT "offer_version_no_chk" CHECK ("app"."offer"."version_no" >= 1),
	CONSTRAINT "offer_salary_amount_chk" CHECK ("app"."offer"."salary_amount_minor" > 0),
	CONSTRAINT "offer_salary_present_chk" CHECK ("app"."offer"."salary_amount_minor" IS NOT NULL OR "app"."offer"."purged_at" IS NOT NULL),
	CONSTRAINT "offer_currency_chk" CHECK ("app"."offer"."salary_currency" IN ('USD','EUR','UAH')),
	CONSTRAINT "offer_gross_net_chk" CHECK ("app"."offer"."gross_net" IN ('GROSS','NET')),
	CONSTRAINT "offer_pay_period_chk" CHECK ("app"."offer"."pay_period" IN ('MONTH','YEAR')),
	CONSTRAINT "offer_probation_days_chk" CHECK ("app"."offer"."probation_days" BETWEEN 30 AND 90),
	CONSTRAINT "offer_additional_terms_chk" CHECK (length("app"."offer"."additional_terms") <= 2000),
	CONSTRAINT "offer_comment_chk" CHECK (length("app"."offer"."decline_comment") <= 500 AND length("app"."offer"."superseded_comment") <= 500),
	CONSTRAINT "offer_letter_chk" CHECK (num_nonnulls("app"."offer"."letter_file_id", "app"."offer"."template_id", "app"."offer"."template_version", "app"."offer"."signer_id", "app"."offer"."signer_name", "app"."offer"."prepared_by", "app"."offer"."prepared_at") IN (0, 7)),
	CONSTRAINT "offer_term_chk" CHECK (num_nonnulls("app"."offer"."letter_date", "app"."offer"."validity_days", "app"."offer"."valid_through", "app"."offer"."valid_until") IN (0, 4) AND "app"."offer"."valid_through" >= "app"."offer"."letter_date"),
	CONSTRAINT "offer_sent_chk" CHECK ("app"."offer"."status" NOT IN ('SENT','ACCEPTED','DECLINED','EXPIRED') OR num_nulls("app"."offer"."sent_at", "app"."offer"."sent_by", "app"."offer"."letter_file_id", "app"."offer"."letter_date") = 0),
	CONSTRAINT "offer_accepted_chk" CHECK ("app"."offer"."status" <> 'ACCEPTED' OR num_nulls("app"."offer"."accepted_at", "app"."offer"."confirmed_start_date", "app"."offer"."answered_on") = 0),
	CONSTRAINT "offer_declined_chk" CHECK ("app"."offer"."status" <> 'DECLINED' OR num_nulls("app"."offer"."declined_at", "app"."offer"."decline_reason_code") = 0),
	CONSTRAINT "offer_expired_chk" CHECK ("app"."offer"."status" <> 'EXPIRED' OR "app"."offer"."expired_at" IS NOT NULL),
	CONSTRAINT "offer_superseded_chk" CHECK ("app"."offer"."status" <> 'SUPERSEDED' OR ("app"."offer"."superseded_at" IS NOT NULL AND "app"."offer"."superseded_cause" IS NOT NULL)),
	CONSTRAINT "offer_superseded_cause_chk" CHECK ("app"."offer"."superseded_cause" IN ('NEW_VERSION','CLOSED','MOVED_BACK'))
);
--> statement-breakpoint
ALTER TABLE "app"."offer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."offer_template" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"body" jsonb NOT NULL,
	"company_name" text NOT NULL,
	"signer_title" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offer_template_body_chk" CHECK (jsonb_typeof("app"."offer_template"."body") = 'object'),
	CONSTRAINT "offer_template_version_chk" CHECK ("app"."offer_template"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "app"."offer_template" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."offer" ADD CONSTRAINT "offer_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."application"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer" ADD CONSTRAINT "offer_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer" ADD CONSTRAINT "offer_letter_file_id_file_object_id_fk" FOREIGN KEY ("letter_file_id") REFERENCES "app"."file_object"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer" ADD CONSTRAINT "offer_template_id_offer_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "app"."offer_template"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer" ADD CONSTRAINT "offer_signer_id_app_user_id_fk" FOREIGN KEY ("signer_id") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer" ADD CONSTRAINT "offer_prepared_by_app_user_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer" ADD CONSTRAINT "offer_sent_by_app_user_id_fk" FOREIGN KEY ("sent_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer" ADD CONSTRAINT "offer_decline_reason_code_rejection_reason_code_fk" FOREIGN KEY ("decline_reason_code") REFERENCES "app"."rejection_reason"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer" ADD CONSTRAINT "offer_outcome_recorded_by_app_user_id_fk" FOREIGN KEY ("outcome_recorded_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer" ADD CONSTRAINT "offer_superseded_by_app_user_id_fk" FOREIGN KEY ("superseded_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer_template" ADD CONSTRAINT "offer_template_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."offer_template" ADD CONSTRAINT "offer_template_updated_by_app_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_one_draft_uq" ON "app"."offer" USING btree ("application_id") WHERE "app"."offer"."status" = 'DRAFT';--> statement-breakpoint
CREATE UNIQUE INDEX "offer_one_sent_uq" ON "app"."offer" USING btree ("application_id") WHERE "app"."offer"."status" = 'SENT';--> statement-breakpoint
CREATE UNIQUE INDEX "offer_one_accepted_uq" ON "app"."offer" USING btree ("application_id") WHERE "app"."offer"."status" = 'ACCEPTED';--> statement-breakpoint
CREATE INDEX "offer_expiry_idx" ON "app"."offer" USING btree ("valid_until","id") WHERE "app"."offer"."status" = 'SENT';--> statement-breakpoint
CREATE INDEX "offer_letter_file_idx" ON "app"."offer" USING btree ("letter_file_id") WHERE "app"."offer"."letter_file_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_template_name_uq" ON "app"."offer_template" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "offer_template_active_uq" ON "app"."offer_template" USING btree ("is_active") WHERE "app"."offer_template"."is_active";--> statement-breakpoint
CREATE FUNCTION app.guard_offer_version() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $guard$
BEGIN
  IF NEW.status = 'DRAFT' OR EXISTS (
    SELECT FROM jsonb_each(to_jsonb(NEW)) n
    WHERE n.key = ANY (ARRAY[
        'application_id', 'version_no',
        'salary_amount_minor', 'salary_currency', 'gross_net', 'pay_period', 'start_date', 'probation_days', 'additional_terms',
        'letter_file_id', 'template_id', 'template_version', 'signer_id', 'signer_name', 'prepared_by', 'prepared_at',
        'letter_date', 'validity_days', 'valid_through', 'valid_until'
      ])
      AND n.value IS DISTINCT FROM to_jsonb(OLD) -> n.key
      AND NOT (n.value = 'null'::jsonb AND NEW.purged_at IS NOT NULL
        AND n.key IN ('salary_amount_minor', 'additional_terms'))
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'OFFER_VERSION_FROZEN';
  END IF;
  RETURN NEW;
END
$guard$;--> statement-breakpoint
CREATE TRIGGER offer_version_frozen
BEFORE UPDATE ON app.offer
FOR EACH ROW WHEN (OLD.status <> 'DRAFT')
EXECUTE FUNCTION app.guard_offer_version();--> statement-breakpoint
REVOKE ALL ON app.offer, app.offer_template FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION app.guard_offer_version() FROM PUBLIC;--> statement-breakpoint
DO $revoke_client_roles$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON app.offer, app.offer_template FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON FUNCTION app.guard_offer_version() FROM %I', client_role);
    END IF;
  END LOOP;
END
$revoke_client_roles$;--> statement-breakpoint
GRANT SELECT, INSERT ON app.offer, app.offer_template TO app_rw;--> statement-breakpoint
GRANT UPDATE ("status", "updated_at", "salary_amount_minor", "salary_currency", "gross_net", "pay_period", "start_date", "probation_days", "additional_terms", "letter_file_id", "template_id", "template_version", "signer_id", "signer_name", "prepared_by", "prepared_at", "letter_date", "validity_days", "valid_through", "valid_until", "sent_by", "sent_at", "answered_on", "confirmed_start_date", "accepted_at", "declined_at", "decline_reason_code", "decline_comment", "outcome_recorded_by", "expired_at", "superseded_at", "superseded_by", "superseded_cause", "superseded_comment") ON app.offer TO app_rw;--> statement-breakpoint
GRANT UPDATE ("name", "body", "company_name", "signer_title", "version", "is_active", "updated_by", "updated_at") ON app.offer_template TO app_rw;--> statement-breakpoint
COMMENT ON COLUMN app.offer.salary_amount_minor IS 'pii';--> statement-breakpoint
COMMENT ON COLUMN app.offer.additional_terms IS 'pii';--> statement-breakpoint
COMMENT ON COLUMN app.offer.decline_comment IS 'pii';--> statement-breakpoint
COMMENT ON COLUMN app.offer.superseded_comment IS 'pii';
