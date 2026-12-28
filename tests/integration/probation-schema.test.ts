import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { kyivDate } from '../../lib/kyiv-date';
import { migrateDatabase } from '../../server/db/migrate';
import {
  demoApplicationId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { PROBATION_ROLLBACK } from '../support/probation-rollback';
import { offerFixtures, terms } from './offer-fixtures';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let fix: Awaited<ReturnType<typeof offerFixtures>>;
beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  fix = await offerFixtures(db.admin);
}, 120_000);
afterAll(() => db.drop());

const IHOR = demoApplicationId('ihor-bondarenko', 0);
const PASS = `status = 'PASSED', actual_end_date = start_date + 40,
  closed_at = now(), closed_by = created_by, updated_at = now()`;
const UNDO = `status = 'ACTIVE', actual_end_date = null, closed_at = null,
  closed_by = null, passed_by_override = false, fail_reason_code = null`;
const ROLLED_BACK = new Error('ROLLED_BACK');

async function attempt(
  connection: (typeof db)['runtime'],
  ...statements: string[]
) {
  await connection
    .begin(async (tx) => {
      for (const statement of statements) await tx.unsafe(statement);
      throw ROLLED_BACK;
    })
    .catch((error: unknown) => {
      if (error !== ROLLED_BACK) throw error;
    });
}

const update = (set: string) =>
  `update app.probation set ${set} where application_id = '${IHOR}'`;

describe('probation guard as app_rw [PROB-05, D282, D283]', () => {
  it.each([
    ['pass', [PASS]],
    ['pass with override', [`${PASS}, passed_by_override = true`]],
    [
      'fail',
      [
        `status = 'FAILED', actual_end_date = start_date, closed_at = now(),
          closed_by = created_by, fail_reason_code = 'OTHER'`,
      ],
    ],
    [
      'correction to an earlier start',
      ['start_date = start_date - 1, planned_end_date = planned_end_date - 1'],
    ],
    ['undo', [PASS, UNDO]],
  ])('allows %s', async (_name, sets) => {
    await expect(
      attempt(db.runtime, ...sets.map(update)),
    ).resolves.toBeUndefined();
  });

  it.each([
    [
      'a later start',
      ['start_date = start_date + 1, planned_end_date = planned_end_date + 1'],
      'PROBATION_EXTENSION_FORBIDDEN',
    ],
    [
      'a later end',
      ['planned_end_date = planned_end_date + 1'],
      'PROBATION_EXTENSION_FORBIDDEN',
    ],
    [
      'an edit of a closed row',
      [PASS, 'updated_at = now()'],
      'PROBATION_IMMUTABLE',
    ],
    [
      'an undo that moves the start',
      [
        PASS,
        `${UNDO}, start_date = start_date - 1, planned_end_date = planned_end_date - 1`,
      ],
      'PROBATION_IMMUTABLE',
    ],
  ])('refuses %s', async (_name, sets, message) => {
    await expect(
      attempt(db.runtime, ...sets.map(update)),
    ).rejects.toMatchObject({ code: 'P0001', message });
  });

  it('refuses an earlier end without an earlier start', async () => {
    await expect(
      attempt(db.runtime, update('planned_end_date = planned_end_date - 1')),
    ).rejects.toMatchObject({ constraint_name: 'probation_planned_end_chk' });
  });

  it.each([
    'probation_days = probation_days - 1',
    'application_id = gen_random_uuid()',
    'offer_id = gen_random_uuid()',
    'created_by = gen_random_uuid()',
  ])('gives no update grant for %s', async (set) => {
    await expect(attempt(db.runtime, update(set))).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('gives no delete grant', async () => {
    await expect(
      attempt(db.runtime, 'delete from app.probation'),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it.each([
    ['delete from app.probation', 'PROBATION_IMMUTABLE'],
    [
      update('probation_days = probation_days - 1'),
      'PROBATION_EXTENSION_FORBIDDEN',
    ],
    [update('application_id = gen_random_uuid()'), 'PROBATION_IMMUTABLE'],
    [update('offer_id = gen_random_uuid()'), 'PROBATION_IMMUTABLE'],
  ])('guards the owner too: %s', async (statement, message) => {
    await expect(attempt(db.admin, statement)).rejects.toMatchObject({
      message,
    });
  });
});

describe('probation constraints [PROB-01..05]', () => {
  const closed = {
    status: 'PASSED',
    actual_end_date: '2026-11-01',
    closed_at: FIXED_CLOCK_ISO,
  };

  async function insert(
    values: Record<string, string | number | boolean | null> = {},
  ) {
    const [free] = await db.admin<{ id: string }[]>`select id
      from app.application where id not in
        (select application_id from app.probation) order by id limit 1`;
    const row = {
      application_id: free!.id,
      start_date: '2026-10-01',
      probation_days: 90,
      planned_end_date: '2026-12-29',
      created_by: fix.userId,
      ...values,
    };
    await db.runtime.begin(async (tx) => {
      await tx`insert into app.probation ${tx(row)}`;
      throw ROLLED_BACK;
    });
  }

  it.each([
    [
      'probation_days_chk',
      { probation_days: 29, planned_end_date: '2026-10-29' },
    ],
    [
      'probation_days_chk',
      { probation_days: 91, planned_end_date: '2026-12-30' },
    ],
    ['probation_planned_end_chk', { planned_end_date: '2026-12-30' }],
    ['probation_status_chk', { ...closed, status: 'OTHER', closed_by: 'USER' }],
    ['probation_closed_chk', { status: 'PASSED' }],
    ['probation_closed_chk', { closed_at: FIXED_CLOCK_ISO }],
    ['probation_closed_chk', closed],
    [
      'probation_actual_end_chk',
      { ...closed, actual_end_date: '2026-09-30', closed_by: 'USER' },
    ],
    [
      'probation_actual_end_chk',
      { ...closed, actual_end_date: '2026-12-30', closed_by: 'USER' },
    ],
    [
      'probation_fail_reason_chk',
      { ...closed, status: 'FAILED', closed_by: 'USER' },
    ],
    ['probation_fail_reason_chk', { fail_reason_code: 'OTHER' }],
    ['probation_override_chk', { passed_by_override: true }],
  ])('refuses %s with %o', async (constraint, values) => {
    await expect(
      insert(
        'closed_by' in values ? { ...values, closed_by: fix.userId } : values,
      ),
    ).rejects.toMatchObject({ constraint_name: constraint });
  });

  it('keeps one probation per application', async () => {
    await expect(insert({ application_id: IHOR })).rejects.toMatchObject({
      constraint_name: 'probation_application_uq',
    });
  });
});

describe('probation seed [CLAUDE.md §8]', () => {
  it('creates a record for every person who started probation', async () => {
    const missing = await db.admin`select a.id from app.application a
      left join app.probation p on p.application_id = a.id
      where a.stage in ('PROBATION', 'PROBATION_PASSED', 'PROBATION_FAILED')
        and p.id is null`;
    expect(missing).toEqual([]);
    const rows = await db.admin`select a.stage, p.status, p.fail_reason_code
      from app.probation p join app.application a on a.id = p.application_id
      order by a.stage`;
    expect([...new Set(rows.map((r) => `${r.stage}:${r.status}`))]).toEqual([
      'PROBATION:ACTIVE',
      'PROBATION_FAILED:FAILED',
      'PROBATION_PASSED:PASSED',
    ]);
  });

  it('keeps the demo person at day 35', async () => {
    const [row] = await db.admin<{ day: number; days: number }[]>`
      select ${kyivDate(new Date(FIXED_CLOCK_ISO))}::date - start_date + 1 as day,
        probation_days as days
      from app.probation where application_id = ${IHOR}`;
    expect(row).toEqual({ day: 35, days: 90 });
  });
});

describe('migration 0049 backfill [ADR-030 §2.3]', () => {
  it('creates one active row per person on probation, from the offer or the vacancy', async () => {
    const [other] = await db.admin<{ id: string }[]>`select id
      from app.application where stage = 'OFFER' order by id limit 1`;
    await db.admin`update app.application
      set stage = 'PROBATION', max_stage_reached = 7,
        stage_entered_at = '2026-11-15T22:30:00Z'
      where id = ${other!.id}`;
    const journal = JSON.parse(
      readFileSync(
        new URL(
          '../../server/db/migrations/meta/_journal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { entries: { tag: string; when: number }[] };
    const entry = journal.entries.find((e) => e.tag === '0049_probation')!;
    await db.admin.begin(async (tx) => {
      await tx.unsafe('set local role app_migrator');
      for (const statement of PROBATION_ROLLBACK) await tx.unsafe(statement);
      await tx.unsafe('reset role');
      await tx`delete from drizzle.__drizzle_migrations where created_at >= ${entry.when}`;
    });
    const [offer] = await db.admin<{ id: string }[]>`insert into app.offer
      ${db.admin({
        ...terms,
        ...fix.sent,
        probation_days: 60,
        application_id: IHOR,
        version_no: 1,
        created_by: fix.userId,
        status: 'ACCEPTED',
        accepted_at: FIXED_CLOCK_ISO,
        confirmed_start_date: '2026-11-01',
        answered_on: '2026-10-20',
      })} returning id`;

    await migrateDatabase(db.source.DATABASE_MIGRATION_URL);

    const rows = await db.admin`select p.application_id, p.offer_id, p.status,
        p.probation_days, p.start_date::text as start_date,
        p.planned_end_date - p.start_date as span,
        p.created_by = a.owner_id as by_owner, v.probation_days as vacancy_days,
        (a.stage_entered_at at time zone 'Europe/Kyiv')::date::text as entered
      from app.probation p join app.application a on a.id = p.application_id
      join app.vacancy v on v.id = a.vacancy_id`;
    const stages = await db.admin`select id from app.application
      where stage = 'PROBATION'`;
    expect(rows.map((r) => r.application_id as string).sort()).toEqual(
      stages.map((r) => r.id as string).sort(),
    );
    const byId = new Map(rows.map((r) => [r.application_id as string, r]));
    expect(byId.get(IHOR)).toMatchObject({
      offer_id: offer!.id,
      probation_days: 60,
      span: 59,
      status: 'ACTIVE',
      by_owner: true,
      start_date: byId.get(IHOR)!.entered,
    });
    const plain = byId.get(other!.id)!;
    expect(plain).toMatchObject({
      offer_id: null,
      probation_days: plain.vacancy_days,
      start_date: '2026-11-16',
      status: 'ACTIVE',
      by_owner: true,
    });
  }, 60_000);
});
