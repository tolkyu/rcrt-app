import { drizzle } from 'drizzle-orm/postgres-js';
import type { ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  candidateRowReadWhere,
  vacancyApplicationReadWhere,
} from '../../server/authz/candidate-scope';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import {
  perfUserId,
  perfVerticalId,
  seedPerf,
} from '../../server/db/seed/perf';
import { listVacancyApplications } from '../../server/repositories/vacancy-application';
import { createTemporaryDatabase } from './temporary-database';

const HOT_APPLICATIONS = 5_000;
const EXPLAIN_RUNS = 3;
const SHARED_BUFFER_CEILING = {
  HEAD_RECRUITER: { active: 245, closed: 310 },
  RECRUITER: { active: 370, closed: 500 },
} as const;

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let hotVacancyId: string;
let captured: { query: string; params: unknown[] } | null = null;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedPerf(db.source);
  const [vacancy] = await db.admin`select v.id from app.vacancy v
    where v.vertical_id = ${perfVerticalId(0)} and v.status = 'OPEN' and v.deleted_at is null
    order by v.public_no limit 1`;
  hotVacancyId = vacancy!.id as string;
  await db.admin`insert into app.application (candidate_id, vacancy_id, vertical_id, stage, max_stage_reached,
      owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at, closed_at, closed_reason_code)
    select c.id, ${hotVacancyId}::uuid, c.vertical_id,
      case when c.n % 4 = 0 then 'WITHDRAWN' else 'NEW' end, 1,
      ${perfUserId(0, 'RECRUITER', 0)}::uuid, ${perfUserId(0, 'RECRUITER', 0)}::uuid, 'DIRECT',
      now(), now() - (c.n % 700) * interval '1 hour',
      case when c.n % 4 = 0 then now() end, null
    from (select id, vertical_id, row_number() over (order by public_no) as n from app.candidate
      where vertical_id = ${perfVerticalId(0)} and deleted_at is null and purged_at is null
      order by public_no limit ${HOT_APPLICATIONS}) c`;
  await db.admin`vacuum (analyze) app.application`;
}, 300_000);
afterAll(() => db.drop());

const scopes = (role: 'HEAD_RECRUITER' | 'RECRUITER') => {
  const auth = buildAuthContext({
    userId: perfUserId(0, 'RECRUITER', 0) as UserId,
    roles: [{ role, verticalId: perfVerticalId(0) }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });
  return {
    scope: vacancyApplicationReadWhere(auth),
    candidateReadable: candidateRowReadWhere(auth),
  };
};

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Relation Name'?: string;
  'Actual Rows'?: number;
  'Shared Hit Blocks'?: number;
  'Shared Read Blocks'?: number;
  Plans?: PlanNode[];
}

async function explain(run: () => Promise<unknown>) {
  captured = null;
  await run();
  const { query, params } = captured!;
  const runs: { Plan: PlanNode; 'Execution Time': number }[] = [];
  for (let attempt = 0; attempt < EXPLAIN_RUNS; attempt++) {
    const [row] = await db.runtime.unsafe(
      `explain (analyze, buffers, format json) ${query}`,
      params as ParameterOrJSON<never>[],
    );
    runs.push(
      (
        row!['QUERY PLAN'] as { Plan: PlanNode; 'Execution Time': number }[]
      )[0]!,
    );
  }
  const root = runs.reduce((best, run) =>
    run['Execution Time'] < best['Execution Time'] ? run : best,
  );
  const nodes: PlanNode[] = [];
  const walk = (node: PlanNode) => {
    nodes.push(node);
    node.Plans?.forEach(walk);
  };
  walk(root.Plan);
  const buffers =
    root.Plan['Shared Hit Blocks']! + root.Plan['Shared Read Blocks']!;
  return { nodes, ms: root['Execution Time'], buffers };
}

const page = (
  role: 'HEAD_RECRUITER' | 'RECRUITER',
  state: 'active' | 'closed',
) =>
  listVacancyApplications(
    drizzle(db.runtime, {
      schema,
      logger: {
        logQuery: (query, params) => {
          captured = { query, params };
        },
      },
    }),
    {
      vacancyId: hotVacancyId,
      ...scopes(role),
      state,
      cursor: null,
      limit: 26,
    },
  );

describe('vacancy application list plan at PERF-01 volume [STORY-VAC-04-3, PERF-02]', () => {
  for (const role of ['HEAD_RECRUITER', 'RECRUITER'] as const)
    for (const state of ['active', 'closed'] as const)
      it(`${role} reads one ${state} page of a vacancy with ${HOT_APPLICATIONS} applications within budget`, async () => {
        const { nodes, ms, buffers } = await explain(() => page(role, state));
        const walk = nodes.find(
          (node) => node['Index Name'] === 'application_vacancy_activity_idx',
        );
        expect(walk?.['Node Type']).toBe('Index Scan');
        expect(walk?.['Actual Rows']).toBe(26);
        const limit = nodes.find((node) => node['Node Type'] === 'Limit');
        expect(limit?.Plans?.map((node) => node['Node Type'])).not.toContain(
          'Sort',
        );
        expect(ms).toBeLessThan(50);
        expect(buffers).toBeLessThan(SHARED_BUFFER_CEILING[role][state]);
      });
});
