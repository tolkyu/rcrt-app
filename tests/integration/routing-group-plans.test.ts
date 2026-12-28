import { drizzle } from 'drizzle-orm/postgres-js';
import type { ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import {
  perfUserId,
  perfVerticalId,
  seedPerf,
} from '../../server/db/seed/perf';
import { listRoutingGroup } from '../../server/repositories/routing-group';
import { listTlRejections } from '../../server/repositories/tl-rejection';
import { createTemporaryDatabase } from './temporary-database';

const BUDGET_MS = 40;
const EXPLAIN_RUNS = 3;
const SCANNED_BY_INDEX = ['vacancy', 'vacancy_stage_count', 'application'];
let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let group: { positionId: string; verticalId: string };
let candidateId: string;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedPerf(db.source);
  const [busiest] = await db.admin`
    select position_id from app.vacancy
    where vertical_id = ${perfVerticalId(0)} and deleted_at is null
    group by position_id order by count(*) desc, position_id limit 1`;
  group = {
    positionId: busiest!.position_id as string,
    verticalId: perfVerticalId(0),
  };
  const [rejected] = await db.admin`
    update app.application set tl_rejected_at = stage_entered_at
    where id in (select id from app.application
      where position_id = ${group.positionId} and team_lead_id = ${perfUserId(0, 'TEAM_LEAD', 0)}
        and stage = 'REJECTED' order by id limit 200)
    returning candidate_id`;
  candidateId = rejected!.candidate_id as string;
  await db.admin`vacuum (analyze) app.application`;
  await db.admin`vacuum (analyze) app.vacancy_stage_count`;
  await db.admin`vacuum (analyze) app.team_lead_priority`;
}, 300_000);
afterAll(() => db.drop());

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Relation Name'?: string;
  Plans?: PlanNode[];
}

const flatten = (node: PlanNode): PlanNode[] => [
  node,
  ...(node.Plans ?? []).flatMap(flatten),
];

async function measure<T>(
  run: (orm: ReturnType<typeof drizzle<typeof schema>>) => Promise<T>,
) {
  const statements: { query: string; params: unknown[] }[] = [];
  const orm = drizzle(db.runtime, {
    schema,
    logger: {
      logQuery: (query, params) => {
        statements.push({ query, params });
      },
    },
  });
  const rows = await run(orm);
  const [statement] = statements;
  const runs: { Plan: PlanNode; 'Execution Time': number }[] = [];
  for (let attempt = 0; attempt < EXPLAIN_RUNS; attempt++) {
    const [row] = await db.runtime.unsafe(
      `explain (analyze, format json) ${statement!.query}`,
      statement!.params as ParameterOrJSON<never>[],
    );
    runs.push(
      (
        row!['QUERY PLAN'] as { Plan: PlanNode; 'Execution Time': number }[]
      )[0]!,
    );
  }
  const best = runs.reduce((a, b) =>
    b['Execution Time'] < a['Execution Time'] ? b : a,
  );
  const nodes = flatten(best.Plan);
  return {
    rows,
    statements: statements.length,
    indexes: nodes.map((node) => node['Index Name']),
    sequential: nodes
      .filter(
        (node) =>
          node['Node Type'] === 'Seq Scan' &&
          SCANNED_BY_INDEX.includes(node['Relation Name'] ?? ''),
      )
      .map((node) => node['Relation Name']),
    ms: best['Execution Time'],
  };
}

describe('routing plans at PERF-01 volume [ROUTE-02, ROUTE-03, PERF-02]', () => {
  it('ranks a position group in one statement through vacancy_position_idx', async () => {
    const { rows, statements, indexes, sequential, ms } = await measure((orm) =>
      listRoutingGroup(orm, group),
    );
    expect(statements).toBe(1);
    expect(rows.length).toBeGreaterThan(5);
    expect(sequential).toEqual([]);
    expect(indexes).toContain('vacancy_position_idx');
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('reads the Team Lead rejections of a candidate by application_tl_rejection_idx', async () => {
    const { rows, statements, indexes, sequential, ms } = await measure((orm) =>
      listTlRejections(orm, {
        candidateId,
        positionId: group.positionId,
      }),
    );
    expect(statements).toBe(1);
    expect(rows.length).toBeGreaterThan(0);
    expect(sequential).toEqual([]);
    expect(indexes).toContain('application_tl_rejection_idx');
    expect(ms).toBeLessThan(BUDGET_MS);
  });
});
