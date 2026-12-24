ALTER TABLE "app"."app_user" ADD COLUMN "invite_right_granted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."app_user" ADD COLUMN "invite_right_granted_by" uuid;--> statement-breakpoint
ALTER TABLE "app"."user_invite" ADD COLUMN "delegated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."app_user" ADD CONSTRAINT "app_user_invite_right_granted_by_app_user_id_fk" FOREIGN KEY ("invite_right_granted_by") REFERENCES "app"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."app_user" ADD CONSTRAINT "app_user_invite_right_chk" CHECK (("app"."app_user"."invite_right_granted_at" IS NULL) = ("app"."app_user"."invite_right_granted_by" IS NULL));