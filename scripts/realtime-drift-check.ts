import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { z } from 'zod';

const stateSchema = z.object({
  trigger: z.object({ enabled: z.string(), type: z.number().int() }).nullable(),
  rlsEnabled: z.boolean().nullable(),
  policies: z.array(
    z.object({
      name: z.string(),
      cmd: z.string(),
      roles: z.array(z.string()),
    }),
  ),
});

const TRIGGER_ROW_AFTER_INSERT = 1 | 4;
const TRIGGER_TIMING_BEFORE = 2;
const TRIGGER_EVENTS = 4 | 8 | 16 | 32;

export function assessRealtimeDrift(input: unknown): string[] {
  const parsed = stateSchema.safeParse(input);
  if (!parsed.success)
    throw new Error('Realtime drift response shape is invalid');
  const { trigger, rlsEnabled, policies } = parsed.data;
  const failures: string[] = [];
  if (
    !trigger ||
    trigger.enabled !== 'O' ||
    (trigger.type & TRIGGER_ROW_AFTER_INSERT) !== TRIGGER_ROW_AFTER_INSERT ||
    (trigger.type & TRIGGER_TIMING_BEFORE) !== 0 ||
    (trigger.type & TRIGGER_EVENTS) !== 4
  )
    failures.push('change_feed_broadcast trigger');
  if (rlsEnabled !== true) failures.push('realtime.messages row security');
  const receive = policies.find(
    (policy) => policy.name === 'change_feed_receive',
  );
  if (
    !receive ||
    receive.cmd !== 'SELECT' ||
    receive.roles.join() !== 'authenticated'
  )
    failures.push('change_feed_receive policy');
  if (policies.some((policy) => policy.name !== 'change_feed_receive'))
    failures.push('unexpected realtime.messages policy');
  return failures;
}

export async function readRealtimeState(sql: postgres.Sql) {
  return sql.begin('read only', async (tx) => {
    const [trigger] =
      await tx`select tgenabled::text as enabled, tgtype::int as type
      from pg_trigger
      where tgrelid = to_regclass('app.change_feed') and tgname = 'change_feed_broadcast' and not tgisinternal`;
    const [table] = await tx`select relrowsecurity as rls from pg_class
      where oid = to_regclass('realtime.messages')`;
    const policies =
      await tx`select policyname as name, cmd, roles::text[] as roles
      from pg_policies where schemaname = 'realtime' and tablename = 'messages'`;
    return {
      trigger: trigger ?? null,
      rlsEnabled: table ? table.rls : null,
      policies,
    };
  });
}

export async function checkHostedRealtime(
  source: Record<string, string | undefined>,
) {
  const url = source.REALTIME_DRIFT_DATABASE_URL;
  if (!url || !URL.canParse(url))
    throw new Error('REALTIME_DRIFT_DATABASE_URL is required');
  const sql = postgres(url, { prepare: false, max: 1, ssl: 'require' });
  try {
    const failures = assessRealtimeDrift(await readRealtimeState(sql));
    if (failures.length > 0)
      throw new Error(`Realtime drift: ${failures.join(', ')}`);
  } finally {
    await sql.end();
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    if (!process.argv.includes('--hosted'))
      throw new Error('Realtime drift hosted reads require --hosted');
    await checkHostedRealtime(process.env);
    console.info('Realtime trigger and realtime.messages policy are in place.');
  } catch (error) {
    console.error(
      error instanceof Error && error.message.startsWith('Realtime drift:')
        ? error.message
        : 'Realtime drift check failed; verify the database URL, read-only access and network. No credentials are logged.',
    );
    process.exitCode = 1;
  }
}
