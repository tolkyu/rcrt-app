import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyCronSchedule,
  CRON_SCHEDULED_JOBS,
  missingExtensions,
  scheduleCron,
} from '../../scripts/cron-schedule';
import { createTemporaryDatabase } from './temporary-database';

const config = {
  appUrl: 'https://app.fixture.test',
  secret: 'fixture-cron-secret-0123456789abcdef',
};

const STUBS = `
  create schema vault;
  create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text);
  create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
  create function vault.create_secret(new_secret text, new_name text) returns void language sql
    as 'insert into vault.secrets (name, secret) values (new_name, new_secret)';
  create function vault.update_secret(secret_id uuid, new_secret text) returns void language sql
    as 'update vault.secrets set secret = new_secret where id = secret_id';
  create schema cron;
  create table cron.job (jobname text primary key, schedule text, command text);
  create function cron.schedule(job_name text, schedule text, command text) returns void language sql
    as 'insert into cron.job values (job_name, schedule, command) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command';
  create schema net;
  create table net.calls (url text, headers jsonb, timeout_ms int);
  create function net.http_get(url text, headers jsonb, timeout_milliseconds int) returns void language sql
    as 'insert into net.calls values (url, headers, timeout_milliseconds)';
`;

let temporary: Awaited<ReturnType<typeof createTemporaryDatabase>>;

beforeAll(async () => {
  temporary = await createTemporaryDatabase();
}, 180_000);
afterAll(async () => {
  await temporary.drop();
});

describe('cron schedule script [ADR-025 7.5]', () => {
  it('stops without changes on a database that has no pg_cron or pg_net', async () => {
    const { admin } = temporary;
    expect(await missingExtensions(admin)).toEqual(
      expect.arrayContaining(['pg_cron', 'pg_net']),
    );
    await expect(scheduleCron(admin, config)).rejects.toThrow(
      /^Missing database extensions: pg_cron, pg_net/,
    );
    const [row] = await admin`select to_regnamespace('cron') as cron`;
    expect(row!.cron).toBeNull();
  });

  it('schedules both jobs once, keeps the secret out of the job and calls with it', async () => {
    const { admin } = temporary;
    await admin.unsafe(STUBS);
    await applyCronSchedule(admin, config);
    const rotated = { ...config, secret: `rotated-${config.secret}` };
    await applyCronSchedule(admin, rotated);
    const jobs = await admin<
      { jobname: string; schedule: string; command: string }[]
    >`select jobname, schedule, command from cron.job order by jobname`;
    expect(jobs.map((job) => [job.jobname, job.schedule])).toEqual([
      ['recruit-handover-finalize', '*/5 * * * *'],
      ['recruit-notifications-dispatch', '*/5 * * * *'],
    ]);
    for (const job of jobs) {
      expect(job.command).not.toContain(config.secret);
      expect(job.command).not.toContain(config.appUrl);
      await admin.unsafe(job.command);
    }
    const calls =
      await admin`select url, headers, timeout_ms from net.calls order by url`;
    expect(calls.map((call) => ({ ...call }))).toEqual(
      [...CRON_SCHEDULED_JOBS].sort().map((job) => ({
        url: `${config.appUrl}/api/cron/${job}`,
        headers: { Authorization: `Bearer ${rotated.secret}` },
        timeout_ms: 60_000,
      })),
    );
  });
});
