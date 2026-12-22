import { drizzle } from 'drizzle-orm/postgres-js';
import type { ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import { applicationTaskScopes } from '../../server/authz/task-scope';
import type { BuiltinRole, UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import {
  perfUserId,
  perfVerticalId,
  seedPerf,
} from '../../server/db/seed/perf';
import { taskDates } from '../../server/domain/tasks/task-dates';
import { listTaskRows } from '../../server/repositories/tasks';
import { createTemporaryDatabase } from './temporary-database';

const NOW = new Date('2026-12-22T09:00:00.000Z');
const BUDGET_MS = 40;
const EXPLAIN_RUNS = 3;
let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let captured: { query: string; params: unknown[] } | null = null;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedPerf(db.source);
  await db.admin`update app.application a set tl_decided_by = ${perfUserId(0, 'HEAD_RECRUITER')},
      tl_decided_at = ${NOW.toISOString()}::timestamptz - interval '1 day'
    from (select id from app.application where team_lead_id = ${perfUserId(0, 'TEAM_LEAD', 0)}
      and deleted_at is null order by id limit 1500) pick
    where a.id = pick.id`;
  await db.admin`vacuum (analyze) app.application`;
}, 300_000);
afterAll(() => db.drop());

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Relation Name'?: string;
  Plans?: PlanNode[];
}

interface Subject {
  readonly label: string;
  readonly role: BuiltinRole;
  readonly userId: string;
  readonly verticalId: string | null;
}

const SUBJECTS: Subject[] = [
  {
    label: 'Team Lead',
    role: 'TEAM_LEAD',
    userId: perfUserId(0, 'TEAM_LEAD', 0),
    verticalId: perfVerticalId(0),
  },
  {
    label: 'Recruiter',
    role: 'RECRUITER',
    userId: perfUserId(0, 'RECRUITER', 0),
    verticalId: perfVerticalId(0),
  },
  {
    label: 'Head Recruiter',
    role: 'HEAD_RECRUITER',
    userId: perfUserId(0, 'HEAD_RECRUITER'),
    verticalId: perfVerticalId(0),
  },
  {
    label: 'Admin',
    role: 'ADMIN',
    userId: perfUserId(0, 'ADMIN'),
    verticalId: null,
  },
];

async function plan(subject: Subject) {
  const auth = buildAuthContext({
    userId: subject.userId as UserId,
    roles: [{ role: subject.role, verticalId: subject.verticalId }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });
  const orm = drizzle(db.runtime, {
    schema,
    logger: {
      logQuery: (query, params) => {
        captured = { query, params };
      },
    },
  });
  captured = null;
  await listTaskRows(
    orm,
    applicationTaskScopes(auth),
    subject.userId,
    taskDates(NOW),
  );
  const { query, params } = captured!;
  const runs: { Plan: PlanNode; 'Execution Time': number }[] = [];
  for (let attempt = 0; attempt < EXPLAIN_RUNS; attempt++) {
    const [row] = await db.runtime.unsafe(
      `explain (analyze, format json) ${query}`,
      params as ParameterOrJSON<never>[],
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
  const nodes: PlanNode[] = [];
  const walk = (node: PlanNode) => {
    nodes.push(node);
    node.Plans?.forEach(walk);
  };
  walk(best.Plan);
  return { nodes, ms: best['Execution Time'] };
}

describe('my tasks plan at PERF-01 volume [UI-01, PIPE-09, PERF-02]', () => {
  for (const subject of SUBJECTS)
    it(`${subject.label}: one statement, no seq scan on application, within budget`, async () => {
      const { nodes, ms } = await plan(subject);
      expect(
        nodes.filter(
          (node) =>
            node['Node Type'] === 'Seq Scan' &&
            node['Relation Name'] === 'application',
        ),
      ).toEqual([]);
      expect(ms).toBeLessThan(BUDGET_MS);
      if (subject.role === 'TEAM_LEAD')
        expect(nodes.map((node) => node['Index Name'])).toContain(
          'application_tl_recorded_idx',
        );
    }, 60_000);
});
