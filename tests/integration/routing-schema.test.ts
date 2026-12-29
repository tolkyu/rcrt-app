import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { ParameterOrJSON, TransactionSql } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../server/db/migrate';
import * as schema from '../../server/db/schema';
import { seedPerf } from '../../server/db/seed/perf';
import { routingGroupQuery } from '../../server/repositories/routing-group';
import { tlRejectionsQuery } from '../../server/repositories/tl-rejection';
import { COMMENTS_ROLLBACK } from '../support/comments-rollback';
import { ROUTING_ROLLBACK } from '../support/routing-rollback';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedPerf(db.source);
  await db.admin`vacuum (analyze) app.application`;
  await db.admin`vacuum (analyze) app.vacancy`;
}, 300_000);
afterAll(() => db.drop());

const routedRows = async () => {
  const [row] = await db.admin`select
      count(*) filter (where routed)::int as routed,
      count(*) filter (where routed and handover_at is null)::int as unmarked
    from app.application`;
  return row as { routed: number; unmarked: number };
};

describe('migration 0044 on a filled database [ROUTE-01, ROUTE-02]', () => {
  it('holds the routed check for the perf seed', async () => {
    const rows = await routedRows();
    expect(rows.routed).toBeGreaterThan(0);
    expect(rows.unmarked).toBe(0);
  });

  it('backfills routed rows without a hand-over time when it is applied', async () => {
    const journal = JSON.parse(
      readFileSync(
        new URL(
          '../../server/db/migrations/meta/_journal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { entries: { tag: string; when: number }[] };
    const entry = journal.entries.find((e) => e.tag === '0044_routing')!;
    const picked = await db.admin<{ id: string }[]>`select id
      from app.application where routed order by id limit 2`;
    const [keep, both] = picked.map((row) => row.id) as [string, string];
    const before = await routedRows();

    await db.admin.begin(async (tx) => {
      await tx.unsafe('set local role app_migrator');
      for (const statement of COMMENTS_ROLLBACK) await tx.unsafe(statement);
      for (const statement of ROUTING_ROLLBACK) await tx.unsafe(statement);
      await tx.unsafe('reset role');
      await tx`update app.application set handover_at = null where id = ${keep}`;
      await tx`update app.application set handover_at = null, handover_due_at = null where id = ${both}`;
      await tx`delete from drizzle.__drizzle_migrations where created_at >= ${entry.when}`;
    });
    await migrateDatabase(db.source.DATABASE_MIGRATION_URL);

    expect(await routedRows()).toEqual(before);
    const filled = await db.admin`select id,
        handover_at = handover_due_at as same,
        handover_at = closed_at as from_close
      from app.application where id in (${keep}, ${both})`;
    expect(filled.find((r) => r.id === keep)).toMatchObject({ same: true });
    expect(filled.find((r) => r.id === both)).toMatchObject({
      same: true,
      from_close: true,
    });
  }, 120_000);
});

describe('routing constraints [ROUTE-01, ROUTE-02]', () => {
  const handedOver = async () => {
    const [row] = await db.admin<{ id: string }[]>`update app.application
      set handover_due_at = closed_at, handover_at = closed_at
      where id = (select id from app.application
        where stage = 'REJECTED' and not routed order by id limit 1)
      returning id`;
    return row!.id;
  };

  it('lets the runtime role write the new columns and refuses impossible states', async () => {
    const id = await handedOver();
    const rw = db.runtime;
    await rw`update app.application set handover_offer = 'PICK' where id = ${id}`;
    await expect(
      rw`update app.application set routed = true where id = ${id}`,
    ).rejects.toMatchObject({
      constraint_name: 'application_handover_offer_chk',
    });
    await expect(
      rw`update app.application set handover_offer = 'ROUTE' where id = ${id}`,
    ).rejects.toMatchObject({
      constraint_name: 'application_handover_offer_chk',
    });
    await rw`update app.application set handover_offer = null where id = ${id}`;
    await expect(
      rw`update app.application set routed = true, handover_at = null where id = ${id}`,
    ).rejects.toMatchObject({
      constraint_name: 'application_routed_handover_chk',
    });
    await rw`update app.application set routed = true where id = ${id}`;
    await rw`update app.application set routed = false where id = ${id}`;

    const [vacancy] = await db.admin<{ id: string }[]>`select id
      from app.vacancy where team_lead_id is not null and status = 'OPEN'
      order by id limit 1`;
    await rw`update app.vacancy set tl_priority_override = 99 where id = ${vacancy!.id}`;
    await expect(
      rw`update app.vacancy set tl_priority_override = 100 where id = ${vacancy!.id}`,
    ).rejects.toMatchObject({
      constraint_name: 'vacancy_tl_priority_override_chk',
    });
    await expect(
      rw`update app.vacancy set team_lead_id = null where id = ${vacancy!.id}`,
    ).rejects.toMatchObject({
      constraint_name: 'vacancy_tl_priority_override_lead_chk',
    });
    await rw`update app.vacancy set tl_priority_override = null where id = ${vacancy!.id}`;
  });

  it('allows one successor of an application when two transactions race', async () => {
    const [source] = await db.admin<{ id: string }[]>`select a.id
      from app.application a where a.stage = 'REJECTED' and not exists (
        select 1 from app.application s where s.routed_from_application_id = a.id)
      order by a.id limit 1`;
    const others = await db.admin<{ id: string }[]>`select c.id
      from app.candidate c join app.application a on a.vertical_id = c.vertical_id
      where a.id = ${source!.id} and c.deleted_at is null and c.id <> a.candidate_id
      order by c.id limit 2`;
    const successor = (tx: TransactionSql, candidateId: string) =>
      tx`insert into app.application (id, candidate_id, vacancy_id, vertical_id,
          position_id, team_lead_id, stage, max_stage_reached, owner_id, sourcer_id,
          source_type, routed_from_application_id, closed_at, stage_entered_at,
          last_activity_at, bonus_amount_minor, bonus_scheme, bonus_fixed_at)
        select ${randomUUID()}, ${candidateId}, vacancy_id, vertical_id, position_id,
          team_lead_id, 'WITHDRAWN', 3, owner_id, sourcer_id, 'ROUTED', id,
          now(), now(), now(), bonus_amount_minor, bonus_scheme, bonus_fixed_at
        from app.application where id = ${source!.id}`;

    let inserted!: () => void;
    let release!: () => void;
    const first = new Promise<void>((resolve) => (inserted = resolve));
    const held = new Promise<void>((resolve) => (release = resolve));
    const winner = db.runtime.begin(async (tx) => {
      await successor(tx, others[0]!.id);
      inserted();
      await held;
    });
    await first;
    let settled = false;
    const loser = db.runtime
      .begin((tx) => successor(tx, others[1]!.id))
      .then(
        () => null,
        (error: { constraint_name?: string }) => error.constraint_name,
      )
      .finally(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(settled).toBe(false);
    release();
    await winner;
    expect(await loser).toBe('application_routed_from_uq');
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

async function explain(statement: { sql: string; params: unknown[] }) {
  const [row] = await db.runtime.unsafe(
    `explain (analyze, format json) ${statement.sql}`,
    statement.params as ParameterOrJSON<never>[],
  );
  const [result] = row!['QUERY PLAN'] as [
    { Plan: PlanNode; 'Execution Time': number },
  ];
  return {
    nodes: nodesOf(result.Plan),
    ms: result['Execution Time'],
  };
}

describe('routing query plans at PERF-01 volume [ROUTE-07, PERF-02]', () => {
  const report = (label: string, ms: number, nodes: PlanNode[]) =>
    process.stdout.write(
      `PLAN ${label} ${ms} ms: ${nodes.map((n) => [n['Node Type'], n['Index Name'] ?? n['Relation Name']].filter(Boolean).join(' ')).join(' > ')}\n`,
    );
  const builder = () => drizzle(db.runtime, { schema });

  it('reads the rejections of the 180-day rule through the new index', async () => {
    const [key] = await db.admin<
      { candidate_id: string; position_id: string }[]
    >`select candidate_id, position_id from app.application
      where tl_rejected_at is not null and position_id is not null
      order by id limit 1`;
    const { nodes, ms } = await explain(
      tlRejectionsQuery(builder(), {
        candidateId: key!.candidate_id,
        positionId: key!.position_id,
      }).toSQL(),
    );
    report('rejections', ms, nodes);
    expect(nodes.map((node) => node['Index Name'])).toContain(
      'application_tl_rejection_idx',
    );
    expect(nodes.map((node) => node['Node Type'])).not.toContain('Seq Scan');
    expect(ms).toBeLessThan(10);
  });

  it('reads one routing group without a sequential scan of vacancies', async () => {
    const [group] = await db.admin<
      { position_id: string; vertical_id: string }[]
    >`select position_id, vertical_id from app.vacancy
      where deleted_at is null and position_id is not null
      group by position_id, vertical_id order by count(*) desc, position_id limit 1`;
    const { nodes, ms } = await explain(
      routingGroupQuery(builder(), {
        positionId: group!.position_id,
        verticalId: group!.vertical_id,
      }).toSQL(),
    );
    report('group', ms, nodes);
    expect(
      nodes.filter(
        (node) =>
          node['Node Type'] === 'Seq Scan' &&
          node['Relation Name'] === 'vacancy',
      ),
    ).toEqual([]);
    expect(nodes.map((node) => node['Index Name'])).toContain(
      'vacancy_position_idx',
    );
    expect(ms).toBeLessThan(40);
  });
});
