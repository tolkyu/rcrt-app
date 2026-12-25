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
const SCANNED_BY_INDEX = [
  'application',
  'interview',
  'reschedule_request',
  'entity_event',
  'comment',
  'comment_mention',
];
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
  await db.admin`update app.interview i
    set result_recorded_for = a.team_lead_id, result_recorded_by = ${perfUserId(0, 'HEAD_RECRUITER')}
    from app.application a
    where a.id = i.application_id and i.kind = 'TL_INTERVIEW' and i.result is not null
      and a.team_lead_id is not null`;
  await db.admin`insert into app.entity_event
      (occurred_at, actor_id, actor_kind, type, vertical_id, vacancy_id, candidate_id,
       application_id, subject_type, subject_id, payload)
    select i.created_at, i.created_by, 'USER', 'interview.scheduled', a.vertical_id, a.vacancy_id,
      a.candidate_id, a.id, 'application', a.id::text,
      jsonb_build_object('v', 1, 'kind', 'TL_INTERVIEW', 'interviewId', i.id,
        'scheduledAt', i.scheduled_at)
    from app.interview i join app.application a on a.id = i.application_id
    where i.kind = 'TL_INTERVIEW'`;
  await db.admin`update app.comment_mention
    set added_at = ${NOW.toISOString()}::timestamptz - interval '1 day'
    where user_id in (${perfUserId(0, 'TEAM_LEAD', 0)}, ${perfUserId(0, 'RECRUITER', 0)})`;
  await db.admin`vacuum (analyze) app.comment`;
  await db.admin`vacuum (analyze) app.comment_mention`;
  await db.admin`vacuum (analyze) app.entity_event`;
  await db.admin`vacuum (analyze) app.application`;
  await db.admin`vacuum (analyze) app.interview`;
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
    it(`${subject.label}: one statement, no seq scan on the large tables, within budget`, async () => {
      const { nodes, ms } = await plan(subject);
      expect(
        nodes
          .filter(
            (node) =>
              node['Node Type'] === 'Seq Scan' &&
              SCANNED_BY_INDEX.includes(node['Relation Name'] ?? ''),
          )
          .map((node) => node['Relation Name']),
      ).toEqual([]);
      expect(ms).toBeLessThan(BUDGET_MS);
      expect(nodes.map((node) => node['Index Name'])).toContain(
        'comment_mention_user_idx',
      );
      if (subject.role === 'TEAM_LEAD')
        for (const index of [
          'application_tl_recorded_idx',
          'interview_result_recorded_for_idx',
          'entity_event_application_idx',
        ])
          expect(nodes.map((node) => node['Index Name'])).toContain(index);
    }, 60_000);
});
