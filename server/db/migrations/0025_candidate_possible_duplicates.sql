RESET ROLE;
--> statement-breakpoint
DO $extension_schema$
DECLARE extension_schema name;
BEGIN
  SELECT n.nspname INTO STRICT extension_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pg_trgm';
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO app_rw', extension_schema);
END
$extension_schema$;
--> statement-breakpoint
SET LOCAL ROLE app_migrator;
