GRANT UPDATE ("merged_into_id", "deleted_at", "deleted_by", "delete_reason") ON "app"."candidate" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("candidate_id", "version", "updated_at") ON "app"."application" TO app_rw;--> statement-breakpoint
GRANT UPDATE ("candidate_id", "version") ON "app"."candidate_file" TO app_rw;
