import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  dashboardKpiSchema,
  type DashboardKpi,
} from '../../lib/schemas/dashboard';
import {
  applicationReadWhere,
  candidateRowReadWhere,
} from '../../server/authz/candidate-scope';
import { buildAuthContext } from '../../server/authz/context';
import type { BuiltinRole, UserId } from '../../server/authz/types';
import { vacancyReadWhere } from '../../server/authz/vacancy-scope';
import * as schema from '../../server/db/schema';
import {
  perfUserId,
  perfVerticalId,
  seedPerf,
} from '../../server/db/seed/perf';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError, UnauthenticatedError } from '../../server/http/errors';
import { readDashboardKpi } from '../../server/repositories/dashboard-kpi';
import { getDashboardKpi } from '../../server/services/dashboard';
import { allowHandMadeApplications } from '../support/hand-made-applications';
import { createTemporaryDatabase } from './temporary-database';

const NOW = new Date('2026-02-15T09:00:00.000Z');
const BEFORE_MONTH = '2026-01-31T21:59:00.000Z';
const FIRST_MOMENT = '2026-01-31T22:00:00.000Z';
const LAST_MOMENT = '2026-02-28T21:59:00.000Z';
const AFTER_MONTH = '2026-02-28T22:00:00.000Z';
const ACTIVE = `('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION')`;
const MONTH = `e.occurred_at >= '${FIRST_MOMENT}' and e.occurred_at < '${AFTER_MONTH}'`;

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let captured: { query: string; params: unknown[] }[] = [];

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedPerf(db.source);
  await allowHandMadeApplications(db.admin);
  const apps =
    await db.admin`select a.id, a.candidate_id, a.vacancy_id, a.vertical_id from app.application a
    join app.candidate c on c.id = a.candidate_id
    where a.deleted_at is null and c.deleted_at is null and c.purged_at is null
      and a.vertical_id = ${perfVerticalId(0)} and a.stage = 'PROBATION'
    order by a.id limit 4`;
  expect(apps.length).toBe(4);
  const [before, first, last, after] = apps;
  for (const [row, at] of [
    [before, BEFORE_MONTH],
    [first, FIRST_MOMENT],
    [last, LAST_MOMENT],
    [after, AFTER_MONTH],
  ] as const)
    await db.admin`insert into app.entity_event (occurred_at, actor_kind, actor_id, type, vertical_id, vacancy_id,
        candidate_id, application_id, subject_type, subject_id, payload)
      values (${at}, 'USER', ${perfUserId(0, 'HEAD_RECRUITER')}, 'application.stage_changed', ${row!.vertical_id as string},
        ${row!.vacancy_id as string}, ${row!.candidate_id as string}, ${row!.id as string}, 'application',
        ${row!.id as string}, ${db.admin.json({ v: 1, from: 'OFFER', to: 'PROBATION' })})`;
  await db.admin`create table app.twin as
    select a.* from app.application a
    where a.stage = 'TL_INTERVIEW' and a.deleted_at is null order by a.id limit 1`;
  await db.admin`update app.twin set id = gen_random_uuid(), vacancy_id = o.id, position_id = o.position_id,
      source_type = 'DIRECT', routed_from_application_id = null
    from (
      select v.id, v.position_id from app.vacancy v, app.twin t
      where v.vertical_id = t.vertical_id and v.position_id <> t.position_id and v.deleted_at is null
      order by v.id limit 1) o`;
  const twin =
    await db.admin`insert into app.application select * from app.twin returning id`;
  await db.admin`drop table app.twin`;
  expect(twin.length).toBe(1);
  await db.admin`vacuum (analyze) app.entity_event`;
}, 300_000);
afterAll(() => db.drop());

function contextOf(role: BuiltinRole, userId: string, verticals: string[]) {
  const orm = drizzle(db.runtime, {
    schema,
    logger: {
      logQuery: (query, params) => {
        captured.push({ query, params });
      },
    },
  });
  return {
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal2' as const,
    },
    auth: buildAuthContext({
      userId: userId as UserId,
      roles: verticals.length
        ? verticals.map((verticalId) => ({ role, verticalId }))
        : [{ role, verticalId: null }],
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db: orm,
    clock: fixedClock(NOW),
  };
}

const V0 = perfVerticalId(0);
const V1 = perfVerticalId(1);
const recruiter = perfUserId(0, 'RECRUITER', 0);
const sparse = perfUserId(0, 'RECRUITER', 5);
const lead = perfUserId(0, 'TEAM_LEAD', 0);
const hr = perfUserId(0, 'HR', 0);

interface Case {
  readonly label: string;
  readonly role: BuiltinRole;
  readonly userId: string;
  readonly verticals: string[];
  readonly application: string;
  readonly candidate: string;
  readonly vacancy: string;
}

const liveCandidate = `c.deleted_at is null and c.merged_into_id is null and c.purged_at is null`;
const throughApplication = (rule: string, verticals: string[], extra = '') =>
  verticals
    .map(
      (
        v,
      ) => `(c.vertical_id = '${v}' and (${extra}c.id in (select x.candidate_id from app.application x
        where x.deleted_at is null and x.vertical_id = '${v}' and ${rule.replaceAll('a.', 'x.')})))`,
    )
    .join(' or ');
const inVerticals = (verticals: string[]) =>
  verticals.map((v) => `'${v}'`).join(', ');
const reach = (verticals: string[]) =>
  `a.vertical_id in (${inVerticals(verticals)}) and a.vertical_id = (select cv.vertical_id from app.candidate cv where cv.id = a.candidate_id)`;

const own = (me: string) => `(a.owner_id = '${me}' or a.sourcer_id = '${me}')`;
const polygraph = 'a.max_stage_reached >= 5';

const CASES: Case[] = [
  {
    label: 'Admin',
    role: 'ADMIN',
    userId: perfUserId(0, 'ADMIN'),
    verticals: [],
    application: 'true',
    candidate: 'true',
    vacancy: 'true',
  },
  {
    label: 'Head Recruiter',
    role: 'HEAD_RECRUITER',
    userId: perfUserId(0, 'HEAD_RECRUITER'),
    verticals: [V0],
    application: reach([V0]),
    candidate: `c.vertical_id = '${V0}'`,
    vacancy: `v.vertical_id = '${V0}'`,
  },
  {
    label: 'Head Recruiter of two verticals',
    role: 'HEAD_RECRUITER',
    userId: perfUserId(0, 'HEAD_RECRUITER'),
    verticals: [V0, V1],
    application: reach([V0, V1]),
    candidate: `c.vertical_id in ('${V0}', '${V1}')`,
    vacancy: `v.vertical_id in ('${V0}', '${V1}')`,
  },
  ...[
    ['Recruiter', recruiter],
    ['Recruiter without work', sparse],
  ].map(([label, me]): Case => ({
    label: label!,
    role: 'RECRUITER',
    userId: me!,
    verticals: [V0],
    application: `${reach([V0])} and ${own(me!)}`,
    candidate: throughApplication(
      own(me!),
      [V0],
      `c.sourcer_id = '${me}' or c.owner_id = '${me}' or `,
    ),
    vacancy: `v.vertical_id = '${V0}' and (exists (select 1 from app.vacancy_recruiter r where r.vacancy_id = v.id and r.user_id = '${me}')
        or exists (select 1 from app.application a where a.vacancy_id = v.id and a.owner_id = '${me}' and a.deleted_at is null
          and ${reach([V0])} and ${own(me!)})
        or (v.status = 'OPEN' and not exists (select 1 from app.vacancy_recruiter r where r.vacancy_id = v.id)))`,
  })),
  ...(['HEAD_HR', 'HR'] as const).map((role): Case => ({
    label: role === 'HR' ? 'HR' : 'Head HR',
    role,
    userId: hr,
    verticals: [V0],
    application: `${reach([V0])} and ${polygraph}`,
    candidate: throughApplication(polygraph, [V0]),
    vacancy: `v.vertical_id = '${V0}'`,
  })),
];

async function expected(who: Case): Promise<DashboardKpi> {
  const visible = `from app.application a join app.candidate c on c.id = a.candidate_id
    where a.deleted_at is null and ${liveCandidate} and (${who.candidate}) and (${who.application})`;
  const [row] = await db.admin.unsafe(`select
    (select count(distinct a.candidate_id)::int ${visible} and a.stage in ${ACTIVE}) as "candidates",
    (select count(*)::int from app.vacancy v where v.deleted_at is null and v.status = 'OPEN' and (${who.vacancy})) as "openVacancies",
    (select count(distinct a.candidate_id)::int ${visible} and a.stage = 'TL_INTERVIEW') as "interviews",
    (select count(distinct e.application_id)::int from app.entity_event e
      join app.application a on a.id = e.application_id join app.candidate c on c.id = a.candidate_id
      where e.type = 'application.stage_changed' and e.payload->>'from' = 'OFFER' and e.payload->>'to' = 'PROBATION' and ${MONTH}
        and a.deleted_at is null and ${liveCandidate} and (${who.candidate}) and (${who.application})) as "startedThisMonth"`);
  return dashboardKpiSchema.parse(row);
}

describe('dashboard KPI counts stay inside the viewer scope [STORY-UI-01-1, D155, D59]', () => {
  const results = new Map<string, DashboardKpi>();
  it.each(CASES)(
    '$label gets exactly the counts of the scope rules',
    async (who) => {
      const got = await getDashboardKpi(
        contextOf(who.role, who.userId, who.verticals),
      );
      expect(got).toEqual(await expected(who));
      results.set(who.label, got);
    },
  );

  it('shows different totals per role and never an unscoped total', () => {
    const admin = results.get('Admin')!;
    for (const [label, kpi] of results) {
      if (label === 'Admin') continue;
      expect(kpi.candidates!, label).toBeLessThan(admin.candidates!);
      expect(kpi.openVacancies!, label).toBeLessThanOrEqual(
        admin.openVacancies!,
      );
    }
    expect(results.get('Head Recruiter')!.candidates!).toBeGreaterThan(
      results.get('Recruiter')!.candidates!,
    );
    expect(results.get('Head Recruiter')!.startedThisMonth).toBeGreaterThan(0);
    expect(admin.startedThisMonth).toBeGreaterThanOrEqual(2);
  });

  it('counts the people at the interview, not their applications [D168]', async () => {
    const [row] = await db.admin
      .unsafe(`select count(*)::int as applications, count(distinct a.candidate_id)::int as people
      from app.application a join app.candidate c on c.id = a.candidate_id
      where a.deleted_at is null and ${liveCandidate} and a.stage = 'TL_INTERVIEW'`);
    expect(row!.applications).toBeGreaterThan(row!.people as number);
    expect(results.get('Admin')!.interviews).toBe(row!.people);
  });

  it('counts the Kyiv month by its first and last minute and nothing around it', async () => {
    const [row] =
      await db.admin`select count(distinct e.application_id)::int as n from app.entity_event e
      where e.type = 'application.stage_changed' and e.payload->>'to' = 'PROBATION'
        and e.occurred_at in (${FIRST_MOMENT}, ${LAST_MOMENT})`;
    expect(row!.n).toBe(2);
  });

  it('refuses a user whose only role is Team Lead with 404 [D311]', async () => {
    await expect(
      getDashboardKpi(contextOf('TEAM_LEAD', lead, [V0])),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      getDashboardKpi(contextOf('TEAM_LEAD', lead, [V0, V1])),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  const withTeamLead = (role: BuiltinRole, me: string) => {
    const alone = contextOf(role, me, [V0]);
    const mixed = {
      ...alone,
      auth: buildAuthContext({
        userId: me as UserId,
        roles: [
          { role, verticalId: V0 },
          { role: 'TEAM_LEAD', verticalId: V0 },
          { role: 'TEAM_LEAD', verticalId: V1 },
        ],
        aal: 'aal2',
        timezone: 'Europe/Kyiv',
      }),
    };
    return { alone, mixed };
  };

  it.each(['HR', 'HEAD_RECRUITER'] as const)(
    'counts a Team Lead who is also %s only over that role [D311]',
    async (role) => {
      const { alone, mixed } = withTeamLead(role, lead);
      expect(await getDashboardKpi(mixed)).toEqual(
        await getDashboardKpi(alone),
      );
    },
  );

  it('leaves out what a Recruiter sees only as the Team Lead of the vacancy [D311]', async () => {
    const { alone, mixed } = withTeamLead('RECRUITER', recruiter);
    const before = await getDashboardKpi(alone);
    const [target] = await db.admin<
      { id: string; teamLeadId: string }[]
    >`select a.id, a.team_lead_id as "teamLeadId" from app.application a
      join app.candidate c on c.id = a.candidate_id
      where a.deleted_at is null and a.vertical_id = ${V0} and c.vertical_id = ${V0}
        and c.deleted_at is null and c.merged_into_id is null and c.purged_at is null
        and a.stage = 'TL_INTERVIEW'
        and c.owner_id is distinct from ${recruiter} and c.sourcer_id is distinct from ${recruiter}
        and not exists (select 1 from app.application x where x.candidate_id = c.id
          and (x.owner_id = ${recruiter} or x.sourcer_id = ${recruiter}))
      order by a.id limit 1`;
    const [open] = await db.admin<
      { id: string; teamLeadId: string }[]
    >`select v.id, v.team_lead_id as "teamLeadId" from app.vacancy v
      where v.vertical_id = ${V0} and v.status = 'OPEN' and v.deleted_at is null
        and exists (select 1 from app.vacancy_recruiter r where r.vacancy_id = v.id)
        and not exists (select 1 from app.vacancy_recruiter r where r.vacancy_id = v.id and r.user_id = ${recruiter})
        and not exists (select 1 from app.application x where x.vacancy_id = v.id and x.owner_id = ${recruiter})
      order by v.id limit 1`;
    expect(target).toBeDefined();
    expect(open).toBeDefined();
    const reassign = (applicationLead: string, vacancyLead: string) =>
      Promise.all([
        db.admin`update app.application set team_lead_id = ${applicationLead} where id = ${target!.id}`,
        db.admin`update app.vacancy set team_lead_id = ${vacancyLead} where id = ${open!.id}`,
      ]);
    await reassign(recruiter, recruiter);
    try {
      const unnarrowed = await readDashboardKpi(mixed.db, {
        now: NOW,
        application: applicationReadWhere(mixed.auth),
        candidate: candidateRowReadWhere(mixed.auth),
        vacancy: vacancyReadWhere(mixed.auth, 'OPEN'),
      });
      expect(unnarrowed.candidates).toBeGreaterThan(before.candidates!);
      expect(unnarrowed.interviews).toBeGreaterThan(before.interviews!);
      expect(unnarrowed.openVacancies).toBeGreaterThan(before.openVacancies!);
      expect(await getDashboardKpi(mixed)).toEqual(before);
    } finally {
      await reassign(target!.teamLeadId, open!.teamLeadId);
    }
  });

  it('refuses Finance, an Admin without a second factor and a user with no role', async () => {
    await expect(
      getDashboardKpi(contextOf('FINANCE', perfUserId(0, 'ADMIN'), [])),
    ).rejects.toBeInstanceOf(NotFoundError);
    const base = contextOf('ADMIN', perfUserId(0, 'ADMIN'), []);
    const withAuth = (
      aal: 'aal1' | 'aal2',
      roles: { role: string; verticalId: null }[],
    ) => ({
      ...base,
      auth: buildAuthContext({
        userId: perfUserId(0, 'ADMIN') as UserId,
        roles,
        aal,
        timezone: 'Europe/Kyiv',
      }),
    });
    await expect(
      getDashboardKpi(withAuth('aal1', [{ role: 'ADMIN', verticalId: null }])),
    ).rejects.toBeInstanceOf(UnauthenticatedError);
    await expect(getDashboardKpi(withAuth('aal2', []))).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('dashboard KPI plan at PERF-01 volume [PERF-05, STORY-UI-01-1]', () => {
  const BUDGET_MS = 150;
  const BUFFER_CEILING: Record<string, number> = {
    Admin: 18_500,
    'Head Recruiter': 59_000,
    'Head Recruiter of two verticals': 108_000,
    Recruiter: 32_000,
    'Recruiter without work': 32_000,
    'Head HR': 29_000,
    HR: 29_000,
  };
  it.each(CASES)(
    '$label reads all four tiles in one statement within budget',
    async (who) => {
      captured = [];
      await getDashboardKpi(contextOf(who.role, who.userId, who.verticals));
      expect(captured).toHaveLength(1);
      const { query, params } = captured[0]!;
      let best = Infinity;
      let buffers = 0;
      for (let run = 0; run < 3; run++) {
        const [row] = await db.runtime.unsafe(
          `explain (analyze, buffers, format json) ${query}`,
          params as never[],
        );
        const root = (
          row!['QUERY PLAN'] as {
            Plan: Record<string, number>;
            'Execution Time': number;
          }[]
        )[0]!;
        if (root['Execution Time'] < best) {
          best = root['Execution Time'];
          buffers =
            root.Plan['Shared Hit Blocks']! + root.Plan['Shared Read Blocks']!;
        }
      }
      process.stdout.write(`KPI ${who.label}: ${best} ms ${buffers} buffers\n`);
      if (process.env.KPI_PLAN === who.label) {
        const text = await db.runtime.unsafe(
          `explain (analyze, buffers) ${query}`,
          params as never[],
        );
        process.stdout.write(
          `${text.map((r) => r['QUERY PLAN']).join('\n')}\n`,
        );
      }
      expect(best).toBeLessThan(BUDGET_MS);
      expect(buffers).toBeLessThan(BUFFER_CEILING[who.label]!);
    },
  );
});
