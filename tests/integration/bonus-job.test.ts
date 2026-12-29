import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GET } from '../../app/api/cron/bonus-earn/route';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { runBonusEarn } from '../../server/jobs/bonus-earn';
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
const as = (name: keyof typeof users, at = NOW) => ({
  ...context('unused@demo', { as: users[name].id, roles: users[name].roles }),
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
    const result = await job(NOW, 'broken');
    expect(result).toMatchObject({ status: 'FAILED', stats: { failed: 1 } });
    await db.admin.unsafe('drop trigger test_bonus_fail on app.bonus_part');
    await db.admin.unsafe('drop function app.test_bonus_fail()');
    expect(await job(NOW, 'repaired')).toMatchObject({ status: 'SUCCEEDED' });
    expect(await state('PASS')).toBeDefined();
  });

  it('answers 404 without the cron secret', async () => {
    const response = await GET(
      new Request('http://localhost/api/cron/bonus-earn'),
    );
    expect(response.status).toBe(404);
  });
});
