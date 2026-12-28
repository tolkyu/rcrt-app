import { and, sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { candidateRowReadWhere } from '../../server/authz/candidate-scope';
import { buildAuthContext } from '../../server/authz/context';
import {
  applicationTaskScopes,
  polygraphQueueScopes,
} from '../../server/authz/task-scope';
import type { BuiltinRole, UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import {
  perfUserId,
  perfVerticalId,
  seedPerf,
} from '../../server/db/seed/perf';
import { taskDates } from '../../server/domain/tasks/task-dates';
import {
  listPolygraphQueueRows,
  polygraphQueueSql,
} from '../../server/repositories/polygraph-queue';
import { listTaskRows } from '../../server/repositories/tasks';
import { offerFixtures } from './offer-fixtures';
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
  'polygraph',
  'offer',
  'probation',
];
let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let captured: { query: string; params: unknown[] } | null = null;

async function seedOffers() {
  const fix = await offerFixtures(db.admin);
  await db.admin`insert into app.offer (application_id, version_no, status,
      created_by, salary_amount_minor, salary_currency, gross_net, pay_period,
      start_date, probation_days, letter_file_id, template_id, template_version,
      signer_id, signer_name, prepared_by, prepared_at, letter_date,
      validity_days, valid_through, valid_until, sent_by, sent_at,
      accepted_at, confirmed_start_date, answered_on, declined_at,
      decline_reason_code)
    select a.id, 1, a.status, ${fix.userId}, 250000, 'USD', 'NET', 'MONTH',
      '2026-12-01', 90, ${fix.fileId}, ${fix.letter.template_id}, 1, ${fix.userId},
      'Олена Тестова', ${fix.userId}, now(), '2026-12-20', 5, '2026-12-25',
      '2026-12-25T22:00:00Z', ${fix.userId}, now(),
      case when a.status = 'ACCEPTED' then now() end,
      case when a.status = 'ACCEPTED' then date '2026-12-21' end,
      case when a.status in ('ACCEPTED', 'DECLINED') then date '2026-12-21' end,
      case when a.status = 'DECLINED' then now() end,
      case when a.status = 'DECLINED' then 'OFFER_DECLINED_BY_CANDIDATE' end
    from (select id, (array['ACCEPTED', 'ACCEPTED', 'DRAFT', 'SENT', 'DECLINED'])[
        row_number() over (order by id) % 5 + 1] as status
      from app.application where stage = 'OFFER' and deleted_at is null
      order by id limit 3000) a`;
}

async function seedFilledVacancies() {
  await db.admin`update app.vacancy set status = 'FILLED',
      closed_at = ${NOW.toISOString()}::timestamptz - interval '20 days'
    where id in (select id from (select id, row_number() over (order by id) as n
      from app.vacancy where deleted_at is null) pick where n % 10 = 0)`;
  await db.admin`update app.probation p set status = 'FAILED',
      actual_end_date = p.start_date, closed_by = p.created_by,
      closed_at = ${NOW.toISOString()}::timestamptz - interval '1 day',
      fail_reason_code = 'PROBATION_DISCIPLINE'
    from app.application a join app.vacancy v on v.id = a.vacancy_id
    where a.id = p.application_id and v.status = 'FILLED'`;
}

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
  await db.admin`update app.polygraph p set
      status = (array['UNASSIGNED', 'ASSIGNED', 'SCHEDULED', 'NO_SHOW', 'PENDING_REVIEW', 'RESULT_RETURNED', 'FAILED', 'PASSED'])[pick.n % 8 + 1],
      hr_user_id = case when pick.n % 8 = 0 then null else ${perfUserId(0, 'HR', 0)}::uuid end,
      city = 'Київ', address = 'вул. Тестова, 1',
      scheduled_at = ${NOW.toISOString()}::timestamptz - (pick.n % 40 - 10) * interval '1 day'
    from (select p.id, row_number() over (order by p.id)::integer as n from app.polygraph p
      join app.application a on a.id = p.application_id
      where a.vertical_id = ${perfVerticalId(0)}) pick
    where p.id = pick.id`;
  await seedOffers();
  await seedFilledVacancies();
  await db.admin`vacuum (analyze) app.offer`;
  await db.admin`vacuum (analyze) app.probation`;
  await db.admin`vacuum (analyze) app.polygraph`;
  await db.admin`vacuum (analyze) app.comment`;
  await db.admin`vacuum (analyze) app.comment_mention`;
  await db.admin`vacuum (analyze) app.entity_event`;
  await db.admin`vacuum (analyze) app.application`;
  await db.admin`vacuum (analyze) app.vacancy`;
  await db.admin`vacuum (analyze) app.interview`;
}, 300_000);
afterAll(() => db.drop());

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Relation Name'?: string;
  'Actual Rows'?: number;
  Plans?: PlanNode[];
}

const relationsUnder = (node: PlanNode): (string | undefined)[] => [
  node['Relation Name'],
  ...(node.Plans ?? []).flatMap(relationsUnder),
];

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
  {
    label: 'HR',
    role: 'HR',
    userId: perfUserId(0, 'HR', 0),
    verticalId: perfVerticalId(0),
  },
  {
    label: 'Head HR',
    role: 'HEAD_HR',
    userId: perfUserId(0, 'HEAD_HR'),
    verticalId: perfVerticalId(0),
  },
];

const authOf = (subject: Subject) =>
  buildAuthContext({
    userId: subject.userId as UserId,
    roles: [{ role: subject.role, verticalId: subject.verticalId }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });

async function measure(
  run: (orm: ReturnType<typeof drizzle<typeof schema>>) => Promise<unknown>,
) {
  const orm = drizzle(db.runtime, {
    schema,
    logger: {
      logQuery: (query, params) => {
        captured = { query, params };
      },
    },
  });
  captured = null;
  await run(orm);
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

const plan = (subject: Subject) =>
  measure((orm) =>
    listTaskRows(
      orm,
      applicationTaskScopes(authOf(subject)),
      subject.userId,
      taskDates(NOW),
    ),
  );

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
      if (subject.role === 'HR' || subject.role === 'HEAD_HR')
        expect(nodes.map((node) => node['Index Name'])).toContain(
          'offer_application_version_uq',
        );
      if (['TEAM_LEAD', 'RECRUITER', 'HEAD_HR'].includes(subject.role))
        expect(nodes.map((node) => node['Index Name'])).toContain(
          'probation_active_end_idx',
        );
      if (subject.role === 'HR' || subject.role === 'HEAD_HR')
        expect(nodes.map((node) => node['Index Name'])).toContain(
          'offer_one_accepted_uq',
        );
      if (subject.role === 'HEAD_RECRUITER')
        for (const index of [
          'probation_failed_closed_idx',
          'application_vacancy_stage_idx',
        ])
          expect(nodes.map((node) => node['Index Name'])).toContain(index);
      if (subject.role === 'RECRUITER') {
        for (const index of [
          'offer_one_accepted_uq',
          'application_active_in_group_uq',
        ])
          expect(nodes.map((node) => node['Index Name'])).toContain(index);
      }
      if (subject.role === 'TEAM_LEAD')
        for (const index of [
          'application_tl_recorded_idx',
          'interview_result_recorded_for_idx',
          'entity_event_application_idx',
        ])
          expect(nodes.map((node) => node['Index Name'])).toContain(index);
    }, 60_000);
});

const ROLE_MIXES: {
  label: string;
  userId: string;
  roles: { role: BuiltinRole; verticalId: string | null }[];
}[] = [
  ...SUBJECTS.map(({ label, userId, role, verticalId }) => ({
    label,
    userId,
    roles: [{ role, verticalId }],
  })),
  {
    label: 'Recruiter and Team Lead in two verticals',
    userId: perfUserId(0, 'RECRUITER', 0),
    roles: [
      { role: 'RECRUITER', verticalId: perfVerticalId(0) },
      { role: 'TEAM_LEAD', verticalId: perfVerticalId(1) },
    ],
  },
  {
    label: 'Team Lead with a recruiter role elsewhere',
    userId: perfUserId(0, 'TEAM_LEAD', 0),
    roles: [
      { role: 'TEAM_LEAD', verticalId: perfVerticalId(0) },
      { role: 'RECRUITER', verticalId: perfVerticalId(1) },
    ],
  },
  {
    label: 'HR with a recruiter role elsewhere',
    userId: perfUserId(0, 'HR', 0),
    roles: [
      { role: 'HR', verticalId: perfVerticalId(0) },
      { role: 'RECRUITER', verticalId: perfVerticalId(1) },
    ],
  },
];

describe('my tasks candidate scope [UI-01, SEC-CORE-05]', () => {
  for (const mix of ROLE_MIXES)
    it(`${mix.label}: keeps exactly the readable candidate rows`, async () => {
      const ctx = buildAuthContext({
        userId: mix.userId as UserId,
        roles: mix.roles,
        aal: 'aal2',
        timezone: 'Europe/Kyiv',
      });
      const scopes = applicationTaskScopes(ctx);
      const orm = drizzle(db.runtime, { schema });
      const readable = (candidateScope: SQL) =>
        sql`select ${schema.application.id} from ${schema.application}
          join ${schema.candidate} on ${schema.candidate.id} = ${schema.application.candidateId}
          where ${and(scopes.read, candidateScope)}`;
      const task = readable(scopes.candidate);
      const full = readable(candidateRowReadWhere(ctx));
      const [counts] =
        await orm.execute(sql`select (select count(*) from (${full}) f)::integer as readable,
          (select count(*) from ((${task}) except (${full})) extra)::integer as extra,
          (select count(*) from ((${full}) except (${task})) lost)::integer as lost`);
      expect(counts).toEqual({
        readable: expect.any(Number),
        extra: 0,
        lost: 0,
      });
      expect(counts!.readable).toBeGreaterThan(0);
    }, 60_000);
});

describe('polygraph queue plan at PERF-01 volume [UI-01, D252, PERF-02]', () => {
  for (const subject of SUBJECTS.filter(({ role }) =>
    ['HR', 'HEAD_HR'].includes(role),
  ))
    it(`${subject.label}: one statement, no seq scan, names read only for returned rows`, async () => {
      const scopes = polygraphQueueScopes(authOf(subject));
      const { nodes, ms } = await measure((orm) =>
        listPolygraphQueueRows(
          orm,
          polygraphQueueSql(scopes, subject.userId, 31, undefined),
        ),
      );
      const limit = nodes.find((node) => node['Node Type'] === 'Limit')!;
      expect(limit['Actual Rows']).toBe(31);
      expect(relationsUnder(limit)).not.toContain('app_user');
      expect(nodes.map((node) => node['Relation Name'])).toContain('app_user');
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
    }, 60_000);
});
