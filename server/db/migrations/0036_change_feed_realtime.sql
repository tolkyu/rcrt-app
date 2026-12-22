RESET ROLE;
--> statement-breakpoint
DO $change_feed_realtime$
BEGIN
  IF to_regprocedure('realtime.send(jsonb,text,text,boolean)') IS NULL
     OR to_regclass('realtime.messages') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL
     OR to_regprocedure('auth.jwt()') IS NULL
     OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    RETURN;
  END IF;

  CREATE SCHEMA app_realtime;
  REVOKE ALL ON SCHEMA app_realtime FROM PUBLIC;
  GRANT USAGE ON SCHEMA app_realtime TO authenticated;

  CREATE FUNCTION app_realtime.emit_change() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $emit$
    BEGIN
      BEGIN
        PERFORM realtime.send(
          jsonb_build_object(
            'entityType', NEW.entity_type,
            'entityId', NEW.entity_id,
            'verticalId', NEW.vertical_id,
            'kind', NEW.kind,
            'mutationId', NEW.mutation_id,
            'at', NEW.created_at
          ),
          'change',
          CASE WHEN NEW.vertical_id IS NOT NULL
            THEN 'vertical:' || NEW.vertical_id::text
            ELSE 'user:' || NEW.user_id::text
          END,
          true
        );
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'change_feed broadcast failed (%)', SQLSTATE;
      END;
      RETURN NULL;
    END
    $emit$;
  REVOKE ALL ON FUNCTION app_realtime.emit_change() FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION app_realtime.emit_change() TO app_migrator;
  GRANT USAGE, CREATE ON SCHEMA app_realtime TO app_migrator;

  SET LOCAL ROLE app_migrator;
  CREATE FUNCTION app_realtime.can_subscribe(p_auth_user uuid, p_aal text, p_topic text)
    RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $gate$
      SELECT p_auth_user IS NOT NULL AND CASE
        WHEN p_topic ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN EXISTS (
          SELECT 1 FROM app.app_user u
          WHERE u.id = substr(p_topic, 6)::uuid AND u.auth_user_id = p_auth_user AND u.is_active
            AND EXISTS (SELECT 1 FROM app.user_role r WHERE r.user_id = u.id AND r.role <> 'FINANCE')
        )
        WHEN p_topic ~ '^vertical:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN EXISTS (
          SELECT 1
          FROM app.app_user u
          JOIN app.user_role r ON r.user_id = u.id
          JOIN app.vertical v ON v.id = substr(p_topic, 10)::uuid
          WHERE u.auth_user_id = p_auth_user
            AND u.is_active
            AND r.role <> 'FINANCE'
            AND (r.vertical_id = v.id OR (r.role = 'ADMIN' AND p_aal = 'aal2'))
        )
        ELSE false
      END
    $gate$;
  REVOKE ALL ON FUNCTION app_realtime.can_subscribe(uuid, text, text) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION app_realtime.can_subscribe(uuid, text, text) TO authenticated;
  CREATE TRIGGER change_feed_broadcast
    AFTER INSERT ON app.change_feed
    FOR EACH ROW EXECUTE FUNCTION app_realtime.emit_change();
  RESET ROLE;
  REVOKE CREATE ON SCHEMA app_realtime FROM app_migrator;

  DROP POLICY IF EXISTS change_feed_receive ON realtime.messages;
  CREATE POLICY change_feed_receive ON realtime.messages
    FOR SELECT TO authenticated
    USING (
      extension = 'broadcast'
      AND app_realtime.can_subscribe(
        (SELECT auth.uid()),
        (SELECT auth.jwt() ->> 'aal'),
        (SELECT realtime.topic())
      )
    );
END
$change_feed_realtime$;
