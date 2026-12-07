-- C2a (STORY-CAND-01-1): the runtime role creates candidates; nothing else changes. Updates and deletes arrive with C2b and C7.
GRANT INSERT ON "app"."candidate" TO app_rw;
-- Rollback (manual, before the create route is deployed): REVOKE INSERT ON app.candidate FROM app_rw; DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1796583014880;
