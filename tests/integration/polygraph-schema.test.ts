import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { getTableColumns } from 'drizzle-orm';
import type { ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPEN_POLYGRAPH_STATUSES } from '../../lib/polygraph-options';
import { migrateDatabase } from '../../server/db/migrate';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { PERF, perfUserId, seedPerf } from '../../server/db/seed/perf';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { POLYGRAPH_ROLLBACK } from '../support/polygraph-rollback';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
}, 120_000);
afterAll(() => db.drop());

const missing = () => db.admin`select a.id from app.application a
  where a.stage = 'POLYGRAPH' and a.deleted_at is null and not exists (
    select from app.polygraph p where p.application_id = a.id
      and p.attempt_no = 1 and p.status = 'UNASSIGNED')`;
const attemptCount = async () => {
  const [row] = await db.admin`select count(*)::int as n from app.polygraph`;
  return row!.n as number;
};

describe('polygraph backfill and rollback [POLY-01, 0046]', () => {
  it('seeds one attempt for every demo application at the stage, once', async () => {
    expect(await missing()).toEqual([]);
    const before = await attemptCount();
    expect(before).toBeGreaterThan(0);
    await seedDemoCandidates(db.source);
    expect(await attemptCount()).toBe(before);
  });

  it('rolls back and backfills the applications that are not deleted', async () => {
    const journal = JSON.parse(
      readFileSync(
        new URL(
          '../../server/db/migrations/meta/_journal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { entries: { tag: string; when: number }[] };
    const entry = journal.entries.find((e) => e.tag === '0046_polygraph')!;
    const before = await attemptCount();
    const [gone] = await db.admin<{ id: string }[]>`update app.application
      set deleted_at = now(), deleted_by = owner_id, delete_reason = 'x'
      where id = (select id from app.application where stage = 'POLYGRAPH'
        order by id limit 1) returning id`;
    await db.admin.begin(async (tx) => {
      await tx.unsafe('set local role app_migrator');
      for (const statement of POLYGRAPH_ROLLBACK) await tx.unsafe(statement);
      await tx.unsafe('reset role');
      await tx`delete from drizzle.__drizzle_migrations where created_at >= ${entry.when}`;
    });
    await migrateDatabase(db.source.DATABASE_MIGRATION_URL);
    expect(await missing()).toEqual([]);
    expect(await attemptCount()).toBe(before - 1);
    expect(
      await db.admin`select 1 from app.polygraph where application_id = ${gone!.id}`,
    ).toHaveLength(0);
  }, 60_000);
});

async function attempt(values: Record<string, string | number | null> = {}) {
  const [application] = await db.admin<
    { id: string }[]
  >`select id from app.application
    where stage <> 'POLYGRAPH' and not exists (select from app.polygraph p
      where p.application_id = application.id) order by id limit 1`;
  const row = {
    application_id: application!.id,
    attempt_no: 1,
    status: 'UNASSIGNED',
    ...values,
  };
  const [created] = await db.runtime<
    { id: string; application_id: string }[]
  >`insert into app.polygraph ${db.runtime(row)} returning id, application_id`;
  return created!;
}

const hr = async () => {
  const [row] = await db.admin<{ id: string }[]>`select id from app.app_user
    order by id limit 1`;
  return row!.id;
};
const at = '2026-11-20T10:00:00Z';
const scheduled = async () => ({
  hr_user_id: await hr(),
  city: 'Київ',
  address: 'вул. Хрещатик, 1',
  scheduled_at: at,
});

async function file() {
  const id = randomUUID();
  const [vertical] = await db.admin<{ id: string }[]>`select id
    from app.vertical order by id limit 1`;
  await db.admin`insert into app.file_object
    (id, bucket, storage_key, vertical_id, owner_type, owner_id, mime_type,
      size_bytes, uploaded_by)
    values (${id}, 'polygraph', ${`${vertical!.id}/${id}`}, ${vertical!.id},
      'polygraph', ${randomUUID()}, 'application/pdf', 1, ${await hr()})`;
  return id;
}

describe('polygraph constraints [POLY-01, POLY-02, D254]', () => {
  it('needs an HR, a time and a place in the statuses that use them', async () => {
    const full = await scheduled();
    for (const [constraint, values] of [
      ['polygraph_hr_chk', { status: 'ASSIGNED' }],
      [
        'polygraph_scheduled_chk',
        { status: 'SCHEDULED', ...full, scheduled_at: null },
      ],
      ['polygraph_place_chk', { status: 'NO_SHOW', ...full, city: null }],
      ['polygraph_place_chk', { status: 'SCHEDULED', ...full, address: null }],
      ['polygraph_status_chk', { status: 'DONE', ...full }],
      ['polygraph_attempt_chk', { attempt_no: 0 }],
    ] as const)
      await expect(attempt(values)).rejects.toMatchObject({
        constraint_name: constraint,
      });
  });

  it('keeps one open attempt and one number per application', async () => {
    const first = await attempt();
    const add = (no: number, status: string) =>
      db.runtime`insert into app.polygraph (application_id, attempt_no, status)
        values (${first.application_id}, ${no}, ${status})`;
    await expect(add(2, 'UNASSIGNED')).rejects.toMatchObject({
      constraint_name: 'polygraph_one_open_attempt_uq',
    });
    await expect(add(1, 'CANCELLED')).rejects.toMatchObject({
      constraint_name: 'polygraph_attempt_uq',
    });
    await add(2, 'CANCELLED');
  });

  it.each(['PASSED', 'FAILED', 'NOT_CONFIRMED', 'CANCELLED'])(
    'lets a %s attempt only lose its personal data',
    async (status) => {
      const { id } = await attempt({
        status,
        ...(await scheduled()),
        review_comment: 'Коментар',
      });
      for (const change of [
        { status: 'ASSIGNED' },
        { review_comment: 'Інший' },
        { scheduled_at: null },
        { hr_user_id: null },
      ])
        await expect(
          db.runtime`update app.polygraph set ${db.runtime(change)} where id = ${id}`,
        ).rejects.toMatchObject({ message: 'POLYGRAPH_ATTEMPT_CLOSED' });
      await db.runtime`update app.polygraph set review_comment = null,
        no_show_comment = null, city = null, address = null, directions = null
        where id = ${id}`;
    },
  );

  it('sets the return columns together and keeps revision keys unique', async () => {
    const { id } = await attempt();
    const [fileId, user] = [await file(), await hr()];
    const add = (no: number, outcome: string, extra = {}) =>
      db.runtime`insert into app.polygraph_result ${db.runtime({
        polygraph_id: id,
        revision_no: no,
        outcome,
        file_id: fileId,
        recorded_by: user,
        recorded_at: at,
        ...extra,
      })}`;
    await add(1, 'PASS');
    await add(2, 'FAIL', { returned_by: user, returned_at: at });
    for (const [constraint, query] of [
      ['polygraph_result_revision_uq', () => add(1, 'FAIL')],
      ['polygraph_result_revision_chk', () => add(0, 'FAIL')],
      ['polygraph_result_outcome_chk', () => add(3, 'NONE')],
      [
        'polygraph_result_returned_chk',
        () => add(3, 'PASS', { returned_at: at }),
      ],
      [
        'polygraph_result_returned_chk',
        () => add(3, 'PASS', { return_comment: 'x' }),
      ],
    ] as const)
      await expect(query()).rejects.toMatchObject({
        constraint_name: constraint,
      });
  });

  it('refuses a second place with the same name in other case', async () => {
    const add = (name: string) =>
      db.runtime`insert into app.polygraph_location (name, city, address)
        values (${name}, 'Київ', 'вул. Хрещатик, 1')`;
    await add('Офіс на Хрещатику');
    await expect(add('офіс на хрещатику')).rejects.toMatchObject({
      constraint_name: 'polygraph_location_name_uq',
    });
  });

  it.each([
    'update app.polygraph set application_id = application_id',
    'update app.polygraph set attempt_no = attempt_no',
    'update app.polygraph_result set outcome = outcome',
    'update app.polygraph_result set comment = comment',
    'delete from app.polygraph',
    'delete from app.polygraph_result',
    'delete from app.polygraph_location',
  ])('denies the runtime role: %s', async (statement) => {
    await expect(db.runtime.unsafe(statement)).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('marks the purged columns as personal data', async () => {
    for (const [table, definition, keys] of [
      ['polygraph', schema.polygraph, schema.polygraphPiiColumns],
      [
        'polygraph_result',
        schema.polygraphResult,
        schema.polygraphResultPiiColumns,
      ],
    ] as const) {
      const marked = await db.admin<{ attname: string }[]>`select a.attname
        from pg_attribute a where a.attrelid = ${`app.${table}`}::regclass
          and col_description(a.attrelid, a.attnum) = 'pii'`;
      const columns: Record<string, { name: string }> =
        getTableColumns(definition);
      expect(marked.map((row) => row.attname).sort()).toEqual(
        keys.map((key) => columns[key]!.name).sort(),
      );
    }
  });
});

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Relation Name'?: string;
  Plans?: PlanNode[];
}
const nodesOf = (node: PlanNode): PlanNode[] => [
  node,
  ...(node.Plans ?? []).flatMap(nodesOf),
];

const OPEN = OPEN_POLYGRAPH_STATUSES.map((status) => `'${status}'`).join();

describe('polygraph query plans at PERF-01 volume [PERF-02, ADR-028 §11]', () => {
  beforeAll(async () => {
    await seedPerf(db.source);
    for (let v = 0; v < PERF.verticals; v++) {
      const user = perfUserId(v, 'HR');
      await db.admin`insert into app.polygraph
        (application_id, attempt_no, status, hr_user_id, city, address, scheduled_at)
        select a.id, 1, 'PASSED', ${user}, 'Київ', 'вул. Хрещатик, 1', a.stage_entered_at
        from app.application a join app.app_user u on u.id = ${user}
        where a.vertical_id = (select vertical_id from app.user_role where user_id = u.id limit 1)
          and a.stage in ('PROBATION', 'PROBATION_PASSED', 'REJECTED')
          and not exists (select from app.polygraph p where p.application_id = a.id)
        order by a.id limit 700`;
      await db.admin`update app.polygraph set status = 'SCHEDULED',
        hr_user_id = ${user}, city = 'Київ', address = 'вул. Хрещатик, 1',
        scheduled_at = created_at + interval '1 day'
        where id in (select p.id from app.polygraph p
          join app.application a on a.id = p.application_id
          join app.user_role r on r.vertical_id = a.vertical_id and r.user_id = ${user}
          where p.status = 'UNASSIGNED' order by p.id limit 40)`;
    }
    await db.admin`vacuum (analyze) app.polygraph`;
  }, 300_000);

  const check = async (
    label: string,
    statement: string,
    params: ParameterOrJSON<never>[],
    indexes: string[],
  ) => {
    const [row] = await db.runtime.unsafe(
      `explain (analyze, format json) ${statement}`,
      params,
    );
    const [result] = row!['QUERY PLAN'] as [
      { Plan: PlanNode; 'Execution Time': number },
    ];
    const nodes = nodesOf(result.Plan);
    process.stdout.write(
      `PLAN ${label} ${result['Execution Time']} ms: ${nodes.map((n) => [n['Node Type'], n['Index Name'] ?? n['Relation Name']].filter(Boolean).join(' ')).join(' > ')}\n`,
    );
    for (const index of indexes)
      expect(nodes.map((n) => n['Index Name'])).toContain(index);
    expect(
      nodes.filter(
        (n) =>
          n['Node Type'] === 'Seq Scan' &&
          ['application', 'polygraph'].includes(n['Relation Name'] ?? ''),
      ),
    ).toEqual([]);
    expect(result['Execution Time']).toBeLessThan(50);
  };

  const sample = async () => {
    const [row] = await db.admin<
      { vertical_id: string; hr_user_id: string; from: string }[]
    >`select a.vertical_id, p.hr_user_id, p.scheduled_at::text as from
      from app.polygraph p join app.application a on a.id = p.application_id
      where p.status = 'SCHEDULED' order by p.scheduled_at desc, p.id limit 1`;
    return row!;
  };

  it('reads the queue of a vertical', async () => {
    const { vertical_id } = await sample();
    await check(
      'queue',
      `select p.id, p.status, p.scheduled_at, a.id, c.full_name, v.title
        from app.polygraph p
        join app.application a on a.id = p.application_id
          and a.stage = 'POLYGRAPH' and a.deleted_at is null and a.vertical_id = $1
        join app.candidate c on c.id = a.candidate_id
        join app.vacancy v on v.id = a.vacancy_id
        where p.status in (${OPEN})
        order by p.scheduled_at nulls first, p.id limit 100`,
      [vertical_id],
      [],
    );
  });

  it('reads the Head HR tasks from the stage and the latest attempt', async () => {
    const { vertical_id } = await sample();
    await check(
      'head tasks',
      `select a.id, p.status from app.application a
        join lateral (select status from app.polygraph
          where application_id = a.id order by attempt_no desc limit 1) p on true
        where a.stage = 'POLYGRAPH' and a.deleted_at is null and a.vertical_id = $1
          and p.status in ('UNASSIGNED', 'PENDING_REVIEW', 'FAILED', 'NOT_CONFIRMED')`,
      [vertical_id],
      ['polygraph_attempt_uq'],
    );
  });

  it('reads the tasks of one assignee', async () => {
    const { hr_user_id } = await sample();
    await check(
      'assignee tasks',
      `select a.id, p.status, p.scheduled_at from app.polygraph p
        join app.application a on a.id = p.application_id
          and a.stage = 'POLYGRAPH' and a.deleted_at is null
        where p.hr_user_id = $1 and p.status in (${OPEN})`,
      [hr_user_id],
      ['polygraph_open_hr_idx'],
    );
  });

  it('reads one calendar week', async () => {
    const { from } = await sample();
    await check(
      'calendar',
      `select p.id, p.scheduled_at, p.status, a.id from app.polygraph p
        join app.application a on a.id = p.application_id and a.deleted_at is null
        where p.scheduled_at >= $1::timestamptz - interval '7 days'
          and p.scheduled_at < $1::timestamptz and p.status <> 'CANCELLED'
        order by p.scheduled_at, p.id limit 500`,
      [from],
      ['polygraph_scheduled_idx'],
    );
  });
});
