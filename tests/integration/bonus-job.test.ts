import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { GET } from '../../app/api/cron/bonus-earn/route';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import * as bonusJob from '../../server/jobs/bonus-earn';
import { runBonusEarn } from '../../server/jobs/bonus-earn';
import { jobContext } from '../../server/jobs/drain-due';
import { earnDueBonus } from '../../server/services/bonus-earn';
import {
  applyBonusLaunch,
  getBonusLaunch,
} from '../../server/services/bonus-launch';
import { addUser } from './comment-fixtures';
import { candidateContextFactory } from './candidate-context';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let pool: ReturnType<typeof postgres>;
let users: Record<
  'admin' | 'head' | 'lead',
  Awaited<ReturnType<typeof addUser>>
>;
const context = candidateContextFactory(() => db.runtime);

const NOW = new Date('2026-11-20T09:00:00Z');
const run = () => drizzle(pool, { schema });
const as = (
  name: keyof typeof users,
  at = NOW,
  aal: 'aal1' | 'aal2' = 'aal2',
) => ({
  ...context('unused@demo', {
    as: users[name].id,
    roles: users[name].roles,
    aal,
  }),
  db: run(),
  clock: fixedClock(at),
});

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  pool = postgres(db.source.DATABASE_URL, { max: 4, prepare: false });
  const [vertical] = await db.admin<{ id: string }[]>`
    select vertical_id as id from app.application limit 1`;
  users = {
    admin: await addUser(db, 'ADMIN', null, 'Адмін задачі'),
    head: await addUser(db, 'HEAD_RECRUITER', vertical!.id, 'Керівник задачі'),
    lead: await addUser(db, 'TEAM_LEAD', vertical!.id, 'Тімлід задачі'),
  };
}, 300_000);
afterAll(async () => {
  await pool.end();
  await db.drop();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const parts = async () => {
  const rows = await db.admin`select application_id, kind, state,
    earned_on::text as earned, recipient_id, updated_at
    from app.bonus_part order by application_id, kind`;
  return [...rows];
};
const job = (at: Date, runKey: string) =>
  runBonusEarn(run(), fixedClock(at), { runKey, batchSize: 2 });

const unlaunch = () =>
  db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from app.bonus_part`;
    await tx`update app.app_setting set bonus_launched_at = null,
      bonus_launch_xid = null`;
    await tx`update app.application set bonus_amount_minor = null,
      bonus_scheme = null, bonus_fixed_at = null`;
  });

describe('launch [BONUS-21, D304]', () => {
  beforeEach(unlaunch);

  it('fills the applications in work once and builds their parts', async () => {
    const preview = await getBonusLaunch(as('admin'));
    expect(preview.launched).toBe(false);
    expect(preview.applicationCount).toBeGreaterThan(0);
    const results = await Promise.allSettled([
      applyBonusLaunch(as('admin')),
      applyBonusLaunch(as('admin')),
    ]);
    const [done] = results.filter((r) => r.status === 'fulfilled');
    const [refused] = results.filter((r) => r.status === 'rejected');
    expect(done).toMatchObject({
      value: { launched: true, applicationCount: preview.applicationCount },
    });
    expect(refused).toMatchObject({
      reason: { status: 409, code: 'BONUS_ALREADY_LAUNCHED' },
    });
    const [counts] = await db.admin`select
      count(*) filter (where bonus_amount_minor is not null)::int as filled,
      count(*) filter (where bonus_fixed_at is not null and stage in
        ('PROBATION_PASSED', 'PROBATION_FAILED', 'REJECTED', 'WITHDRAWN'))::int
        as finished from app.application`;
    expect(counts).toEqual({
      filled: preview.applicationCount,
      finished: 0,
    });
    const built = await parts();
    expect(built.length).toBeGreaterThan(0);
    const [audit] = await db.admin`select count(*)::int as n from app.audit_log
      where action = 'bonus.launch_applied'`;
    expect(audit!.n).toBe(1);
    expect((await getBonusLaunch(as('admin'))).launched).toBe(true);
  });

  it.each([
    ['head', 403],
    ['lead', 404],
  ] as const)('denies the %s', async (name, status) => {
    await expect(getBonusLaunch(as(name))).rejects.toMatchObject({ status });
    await expect(applyBonusLaunch(as(name))).rejects.toMatchObject({ status });
  });

  it('requires the second factor before previewing or applying', async () => {
    for (const act of [getBonusLaunch, applyBonusLaunch])
      await expect(act(as('admin', NOW, 'aal1'))).rejects.toMatchObject({
        status: 401,
        code: 'MFA_REQUIRED',
      });
  });

  it('reselects an add committed while launch waits for the setting lock', async () => {
    const [source] = await run()
      .select()
      .from(schema.application)
      .where(eq(schema.application.stage, 'NEW'))
      .orderBy(schema.application.id)
      .limit(1);
    const applicationId = randomUUID();
    const candidateId = randomUUID();
    let pending:
      | Promise<
          PromiseSettledResult<Awaited<ReturnType<typeof applyBonusLaunch>>>[]
        >
      | undefined;
    await drizzle(db.admin, { schema }).transaction(async (tx) => {
      await tx.execute(
        sql`select id from app.app_setting where id = 1 for key share`,
      );
      await tx.insert(schema.candidate).values({
        id: candidateId,
        verticalId: source!.verticalId,
        fullName: 'Запуск бонусів',
        sourcerId: source!.sourcerId,
        ownerId: source!.ownerId,
        sourcerSince: NOW,
        lastActivityAt: NOW,
      });
      await tx.insert(schema.application).values({
        ...source!,
        id: applicationId,
        candidateId,
        bonusAmountMinor: null,
        bonusScheme: null,
        bonusFixedAt: null,
      });
      pending = Promise.allSettled([applyBonusLaunch(as('admin'))]);
      await expect
        .poll(async () => {
          const [row] = await tx.execute<{
            n: number;
          }>(sql`select count(*)::int as n from pg_stat_activity
          where wait_event_type = 'Lock' and pg_backend_pid() = any(pg_blocking_pids(pid))`);
          return row!.n;
        })
        .toBe(1);
    });
    expect((await pending!)![0]).toMatchObject({ status: 'fulfilled' });
    const [stored] = await db.admin`select bonus_fixed_at from app.application
      where id = ${applicationId}`;
    expect(stored!.bonus_fixed_at).not.toBeNull();
  });

  it('previews missing amounts and permanently fixes those rows without a bonus', async () => {
    const [source] = await db.admin<
      { id: string }[]
    >`select distinct v.position_id as id
      from app.application a join app.vacancy v on v.id = a.vacancy_id
      where a.stage = 'PROBATION' limit 1`;
    await db.admin.begin(async (tx) => {
      await tx`select id from app.position where id = ${source!.id} for update`;
      await tx`update app.position set bonus_amount_minor = null
        where id = ${source!.id}`;
      await tx`update app.vacancy set bonus_override = false
        where position_id = ${source!.id}`;
    });
    const preview = await getBonusLaunch(as('admin'));
    expect(preview.positions).toContainEqual(
      expect.objectContaining({
        positionId: source!.id,
        hasAmount: false,
      }),
    );
    const result = await applyBonusLaunch(as('admin'));
    expect(result.applicationCount).toBe(preview.applicationCount);
    const [missing] =
      await db.admin`select count(*)::int as n from app.application a
      join app.vacancy v on v.id = a.vacancy_id
      where v.position_id = ${source!.id} and a.bonus_fixed_at is not null
        and a.bonus_amount_minor is null and a.bonus_scheme is null`;
    expect(missing!.n).toBeGreaterThan(0);
    await db.admin`update app.position set bonus_amount_minor = 100000,
      bonus_scheme = 'SPLIT_30_70' where id = ${source!.id}`;
  });

  it('reports committed launch success even when the following job is unavailable', async () => {
    vi.spyOn(bonusJob, 'runBonusEarn').mockRejectedValueOnce(
      new Error('private database details'),
    );
    await expect(applyBonusLaunch(as('admin'))).resolves.toMatchObject({
      launched: true,
    });
    await expect(applyBonusLaunch(as('admin'))).rejects.toMatchObject({
      status: 409,
      code: 'BONUS_ALREADY_LAUNCHED',
    });
  });
});

describe('daily job bonus-earn [BONUS-04, BONUS-15]', () => {
  let target: string;

  beforeAll(async () => {
    await unlaunch();
    await applyBonusLaunch(as('admin', new Date('2026-10-01T09:00:00Z')));
    const [row] = await db.admin<{ id: string }[]>`
      select p.application_id as id from app.probation p
      join app.bonus_part b on b.application_id = p.application_id
      where p.status = 'ACTIVE' and b.kind = 'DAY_30' and b.state = 'PLANNED'
      limit 1`;
    target = row!.id;
  });

  const dueDay = async () => {
    const [row] = await db.admin<{ due: string; before: string }[]>`
      select expected_on::text as due, (expected_on - 1)::text as before
      from app.bonus_part where application_id = ${target} and kind = 'DAY_30'`;
    return row!;
  };
  const state = async (kind: string) => {
    const [row] = await db.admin`select state, earned_on::text as earned
      from app.bonus_part where application_id = ${target} and kind = ${kind}`;
    return row;
  };
  const version = async () => {
    const [row] = await db.admin`select version from app.application
      where id = ${target}`;
    return row!.version;
  };

  it('earns on the due day, keeps the due date when late and writes nothing twice', async () => {
    const { due, before } = await dueDay();
    const at = (day: string) => new Date(`${day}T09:00:00Z`);
    await job(at(before), 'before');
    expect(await state('DAY_30')).toMatchObject({ state: 'PLANNED' });
    const bumped = await version();
    const late = new Date(at(due).getTime() + 3 * 86_400_000);
    expect(await job(late, 'late')).toMatchObject({ status: 'SUCCEEDED' });
    expect(await state('DAY_30')).toEqual({ state: 'EARNED', earned: due });
    expect(await version()).toBe(bumped);
    const settled = await parts();
    await job(late, 'again-1');
    expect(await parts()).toEqual(settled);
    expect(await job(late, 'again-1')).toEqual({ status: 'SKIPPED' });
  });

  it('follows a changed former employee mark', async () => {
    const [row] = await db.admin<{ id: string }[]>`
      select candidate_id as id from app.application where id = ${target}`;
    const mark = (value: boolean) =>
      db.admin`update app.candidate set former_employee = ${value}
        where id = ${row!.id}`;
    await mark(true);
    await job(NOW, 'marked');
    expect(await state('PASS')).toMatchObject({ state: 'CANCELLED' });
    await mark(false);
    await job(NOW, 'cleared');
    expect(await state('PASS')).toMatchObject({ state: 'PLANNED' });
  });

  it.each(['candidate', 'vacancy', 'application'] as const)(
    'skips a busy %s without waiting for the transition',
    async (table) => {
      const [refs] = await db.admin<
        { candidate_id: string; vacancy_id: string }[]
      >`
        select candidate_id, vacancy_id from app.application where id = ${target}`;
      const id =
        table === 'candidate'
          ? refs!.candidate_id
          : table === 'vacancy'
            ? refs!.vacancy_id
            : target;
      const before = await parts();
      await db.admin.begin(async (holder) => {
        await holder.unsafe(
          `select id from app.${table} where id = $1 for update`,
          [id],
        );
        await run().transaction(async (tx) => {
          await tx.execute(sql`set local lock_timeout = '200ms'`);
          await expect(
            earnDueBonus(jobContext(tx, fixedClock(NOW)), target),
          ).resolves.toBe(false);
        });
      });
      expect(await parts()).toEqual(before);
    },
  );

  it('runs overlapping slots without duplicate parts or events', async () => {
    const results = await Promise.all([
      job(NOW, 'overlap-a'),
      job(NOW, 'overlap-b'),
    ]);
    expect(results.every((result) => result.status === 'SUCCEEDED')).toBe(true);
    const before = await parts();
    const [events] =
      await db.admin`select count(*)::int as n from app.entity_event
      where type like 'bonus.%'`;
    await job(NOW, 'overlap-after');
    expect(await parts()).toEqual(before);
    const [after] =
      await db.admin`select count(*)::int as n from app.entity_event
      where type like 'bonus.%'`;
    expect(after).toEqual(events);
  });

  it('reports a failed row and finishes the others', async () => {
    await db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from app.bonus_part`;
    });
    await db.admin.unsafe(`create function app.test_bonus_fail() returns trigger
      language plpgsql as $$ begin if new.application_id = '${target}' then
      raise exception 'TEST_FAILURE'; end if; return new; end $$`);
    await db.admin.unsafe(`create trigger test_bonus_fail before insert on
      app.bonus_part for each row execute function app.test_bonus_fail()`);
    try {
      const result = await job(NOW, 'broken');
      expect(result).toMatchObject({ status: 'FAILED', stats: { failed: 1 } });
    } finally {
      await db.admin.unsafe('drop trigger test_bonus_fail on app.bonus_part');
      await db.admin.unsafe('drop function app.test_bonus_fail()');
    }
    expect(await job(NOW, 'broken')).toMatchObject({ status: 'SUCCEEDED' });
    expect(await state('PASS')).toBeDefined();
  });

  it('answers 404 without the cron secret', async () => {
    vi.stubEnv('CRON_SECRET', undefined);
    const response = await GET(
      new Request('http://localhost/api/cron/bonus-earn'),
    );
    expect(response.status).toBe(404);
  });

  it('hides internal cron failures and makes failed runs retryable', async () => {
    const secret = 'x'.repeat(32);
    vi.stubEnv('CRON_SECRET', secret);
    vi.spyOn(bonusJob, 'runBonusEarnNow').mockRejectedValueOnce(
      new Error('private database details'),
    );
    const response = await GET(
      new Request('http://localhost/api/cron/bonus-earn', {
        headers: { Authorization: `Bearer ${secret}` },
      }),
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  });
});
