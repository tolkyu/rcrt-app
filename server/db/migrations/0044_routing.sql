ALTER TABLE "app"."application" ADD COLUMN "handover_offer" text;--> statement-breakpoint
ALTER TABLE "app"."vacancy" ADD COLUMN "tl_priority_override" smallint;--> statement-breakpoint
CREATE UNIQUE INDEX "application_routed_from_uq" ON "app"."application" USING btree ("routed_from_application_id") WHERE "app"."application"."routed_from_application_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "application_tl_rejection_idx" ON "app"."application" USING btree ("candidate_id","position_id") INCLUDE ("team_lead_id","tl_rejected_at") WHERE "app"."application"."tl_rejected_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "application_handover_offer_idx" ON "app"."application" USING btree ("owner_id","closed_at") WHERE "app"."application"."handover_offer" IS NOT NULL AND "app"."application"."deleted_at" IS NULL;--> statement-breakpoint
UPDATE "app"."application" SET "handover_due_at" = COALESCE("handover_due_at", "closed_at"), "handover_at" = COALESCE("handover_due_at", "closed_at") WHERE "routed" AND "handover_at" IS NULL;--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_routed_handover_chk" CHECK (NOT "app"."application"."routed" OR "app"."application"."handover_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "app"."application" ADD CONSTRAINT "application_handover_offer_chk" CHECK ("app"."application"."handover_offer" IS NULL OR ("app"."application"."handover_offer" IN ('SUGGEST','PICK','PICK_HEAD') AND "app"."application"."stage" = 'REJECTED' AND "app"."application"."handover_at" IS NOT NULL AND NOT "app"."application"."routed"));--> statement-breakpoint
ALTER TABLE "app"."vacancy" ADD CONSTRAINT "vacancy_tl_priority_override_chk" CHECK ("app"."vacancy"."tl_priority_override" BETWEEN 0 AND 99);--> statement-breakpoint
ALTER TABLE "app"."vacancy" ADD CONSTRAINT "vacancy_tl_priority_override_lead_chk" CHECK ("app"."vacancy"."tl_priority_override" IS NULL OR "app"."vacancy"."team_lead_id" IS NOT NULL);--> statement-breakpoint
GRANT UPDATE ("routed", "handover_offer") ON "app"."application" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("tl_priority_override") ON "app"."vacancy" TO app_rw;