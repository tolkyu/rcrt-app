import { pathToFileURL } from 'node:url';
import postgres, { type Sql } from 'postgres';
import { z } from 'zod';
import { parseMigrationDatabaseUrl } from '../lib/env';
import { toolErrorSummary } from '../server/db/tool-error';

export const CRON_SCHEDULED_JOBS = [
  'notifications-dispatch',
  'handover-finalize',
] as const;

const EXTENSIONS = ['pg_cron', 'pg_net', 'supabase_vault'];
const URL_SECRET = 'recruit_cron_app_url';
const BEARER_SECRET = 'recruit_cron_secret';

const configSchema = z.object({
  APP_URL: z
    .url({ protocol: /^https$/ })
    .refine(
      (value) =>
        !['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname),
    )
    .transform((value) => new URL(value).origin),
  CRON_SECRET: z.string().trim().min(32),
});

export function parseCronScheduleConfig(
  source: Record<string, string | undefined>,
) {
  const result = configSchema.safeParse(source);
  if (!result.success)
    throw new Error(
      `Invalid environment variables: ${result.error.issues
        .map((issue) => issue.path.join('.'))
        .join(', ')}`,
    );
  return {
    appUrl: result.data.APP_URL,
    secret: result.data.CRON_SECRET,
  };
}

export type CronScheduleConfig = ReturnType<typeof parseCronScheduleConfig>;

const secretValue = (name: string) =>
  `(select decrypted_secret from vault.decrypted_secrets where name = '${name}')`;

export const cronCommand = (job: (typeof CRON_SCHEDULED_JOBS)[number]) =>
  `select net.http_get(url := ${secretValue(URL_SECRET)} || '/api/cron/${job}', headers := jsonb_build_object('Authorization', 'Bearer ' || ${secretValue(BEARER_SECRET)}), timeout_milliseconds := 60000)`;

export async function missingExtensions(sql: Sql): Promise<string[]> {
  const rows = await sql<{ name: string }[]>`
    select name from pg_available_extensions where name in ${sql(EXTENSIONS)}
  `;
  return EXTENSIONS.filter((name) => !rows.some((row) => row.name === name));
}

export async function applyCronSchedule(
  sql: Sql,
  config: CronScheduleConfig,
): Promise<void> {
  await sql.begin(async (tx) => {
    for (const [name, value] of [
      [URL_SECRET, config.appUrl],
      [BEARER_SECRET, config.secret],
    ] as const) {
      const [existing] = await tx<{ id: string }[]>`
        select id from vault.secrets where name = ${name}
      `;
      if (existing)
        await tx`select vault.update_secret(${existing.id}::uuid, ${value})`;
      else await tx`select vault.create_secret(${value}, ${name})`;
    }
    for (const job of CRON_SCHEDULED_JOBS)
      await tx`select cron.schedule(${`recruit-${job}`}, '*/5 * * * *', ${cronCommand(job)})`;
  });
}

export async function scheduleCron(
  sql: Sql,
  config: CronScheduleConfig,
): Promise<void> {
  const missing = await missingExtensions(sql);
  if (missing.length)
    throw new Error(`Missing database extensions: ${missing.join(', ')}`);
  await sql`create extension if not exists pg_cron`;
  await sql`create extension if not exists pg_net`;
  await sql`create extension if not exists supabase_vault`;
  await applyCronSchedule(sql, config);
}

export const scheduledMessage = (config: CronScheduleConfig) =>
  `Scheduled every 5 minutes on ${config.appUrl}: ${CRON_SCHEDULED_JOBS.join(', ')}`;

async function main() {
  const config = parseCronScheduleConfig(process.env);
  const sql = postgres(parseMigrationDatabaseUrl(process.env), {
    prepare: false,
    max: 1,
    onnotice: () => undefined,
  });
  try {
    await scheduleCron(sql, config);
    console.info(scheduledMessage(config));
  } finally {
    await sql.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    const message =
      error instanceof Error &&
      /^(Invalid environment variables|Missing database extensions):/.test(
        error.message,
      )
        ? error.message
        : `Cron scheduling failed (${toolErrorSummary(error)})`;
    console.error(message);
    process.exitCode = 1;
  });
}
