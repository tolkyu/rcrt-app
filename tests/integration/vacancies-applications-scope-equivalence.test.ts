import { drizzle } from 'drizzle-orm/postgres-js';
import type { ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  candidateReadWhere,
  candidateRowReadWhere,
  vacancyApplicationReadWhere,
  vacancyApplicationRowReadWhere,
} from '../../server/authz/candidate-scope';
import { buildAuthContext } from '../../server/authz/context';
import type { BuiltinRole, UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import {
  perfUserId,
  perfVerticalId,
  seedPerf,
} from '../../server/db/seed/perf';
import { listVacancyApplications } from '../../server/repositories/vacancy-application';
import { countVisibleByStage } from '../../server/repositories/vacancy-stage-count';
import { allowHandMadeApplications } from '../support/hand-made-applications';
import { createTemporaryDatabase } from './temporary-database';

const PAGE = 26;
const ACTIVE = `('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION')`;

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let hotVacancyId: string;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedPerf(db.source);
  await allowHandMadeApplications(db.admin);
  const [vacancy] = await db.admin`select v.id from app.vacancy v
    where v.vertical_id = ${perfVerticalId(0)} and v.status = 'OPEN' and v.deleted_at is null
    order by v.public_no limit 1`;
  hotVacancyId = vacancy!.id as string;
  const recruiters = [0, 1, 2].map((n) => perfUserId(0, 'RECRUITER', n));
  await db.admin`insert into app.application (candidate_id, vacancy_id, vertical_id, stage, max_stage_reached,
      owner_id, sourcer_id, team_lead_id, source_type, stage_entered_at, last_activity_at, closed_at,
      deleted_at, deleted_by, delete_reason)
    select c.id, ${hotVacancyId}::uuid, ${perfVerticalId(0)}::uuid, c.stage,
      greatest(app.stage_rank(c.stage), 1 + c.n % 7),
      (${recruiters}::uuid[])[1 + c.n % 3],
      (${recruiters}::uuid[])[1 + (c.n / 3) % 3],
      case when c.n % 5 < 2 then ${perfUserId(0, 'TEAM_LEAD', 0)}::uuid end,
      'DIRECT', now(), now() - (c.n % 90) * interval '1 hour',
      case when c.n % 4 = 0 then now() end,
      case when c.n % 17 = 0 then now() end,
      case when c.n % 17 = 0 then ${perfUserId(0, 'HEAD_RECRUITER')}::uuid end,
      case when c.n % 17 = 0 then 'duplicate' end
    from (select id, n,
      case when n % 4 = 0 then 'WITHDRAWN' else (array['NEW','IN_WORK','SUBMITTED_TO_TL','OFFER'])[n % 4 + 1] end as stage
    from (select id, row_number() over (order by public_no) as n from (
      select id, public_no from app.candidate where vertical_id = ${perfVerticalId(0)}
        and deleted_at is null and purged_at is null order by public_no limit 1200
    ) picked) numbered) c`;
  await db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`create temporary table picked on commit drop as
      select candidate_id as id, row_number() over (order by candidate_id) as n from app.application
      where vacancy_id = ${hotVacancyId} and owner_id = any(${recruiters}::uuid[])`;
    await tx`update app.candidate c set vertical_id = ${perfVerticalId(1)}::uuid from picked p
      where p.id = c.id and p.n % 11 = 0`;
    await tx`update app.candidate c set deleted_at = now(), deleted_by = ${perfUserId(0, 'HEAD_RECRUITER')}::uuid,
      delete_reason = 'Дублікат' from picked p where p.id = c.id and p.n % 13 = 0 and c.deleted_at is null`;
    await tx`update app.candidate c set merged_into_id = (select id from picked where n = 1) from picked p
      where p.id = c.id and p.n % 29 = 0`;
    await tx`update app.candidate c set owner_id = ${recruiters[0]!}::uuid from picked p
      where p.id = c.id and p.n % 7 = 0`;
    await tx`insert into app.application (candidate_id, vacancy_id, vertical_id, stage, max_stage_reached,
        owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at, closed_at)
      select c.id, ${hotVacancyId}::uuid, c.vertical_id, 'WITHDRAWN', 1, ${recruiters[0]!}::uuid,
        ${recruiters[0]!}::uuid, 'DIRECT', now(), now(), now()
      from app.candidate c where c.vertical_id = ${perfVerticalId(0)} and c.purged_at is not null
      order by c.public_no limit 1`;
    await tx`update app.candidate c set sourcer_id = ${recruiters[1]!}::uuid from picked p
      where p.id = c.id and p.n % 9 = 0`;
  });
  await db.admin`vacuum (analyze) app.application`;
  await db.admin`vacuum (analyze) app.candidate`;
}, 300_000);
afterAll(() => db.drop());

interface Caller {
  readonly label: string;
  readonly role: BuiltinRole;
  readonly userId: string;
  readonly verticals: readonly string[];
  readonly grants: readonly string[];
}

const one = [perfVerticalId(0)];
const two = [perfVerticalId(0), perfVerticalId(1)];
const caller = (
  label: string,
  role: BuiltinRole,
  userId: string,
  verticals: readonly string[],
  grants: readonly string[],
): Caller => ({ label, role, userId, verticals, grants });

const own = (me: string) => `(a.owner_id = '${me}' or a.sourcer_id = '${me}')`;
const fromPolygraph = 'a.max_stage_reached >= 5';
const submittedTo = (me: string) =>
  `a.team_lead_id = '${me}' and a.max_stage_reached >= 3`;

const recruiter0 = perfUserId(0, 'RECRUITER', 0);
const recruiter1 = perfUserId(0, 'RECRUITER', 1);
const lead = perfUserId(0, 'TEAM_LEAD', 0);
const hr = perfUserId(0, 'HR', 0);

const CALLERS = [
  caller('Admin', 'ADMIN', perfUserId(0, 'ADMIN'), [], ['true']),
  caller(
    'Head Recruiter',
    'HEAD_RECRUITER',
    perfUserId(0, 'HEAD_RECRUITER'),
    one,
    ['true'],
  ),
  caller('Recruiter', 'RECRUITER', recruiter0, one, [own(recruiter0)]),
  caller('second Recruiter', 'RECRUITER', recruiter1, one, [own(recruiter1)]),
  caller('Recruiter in two verticals', 'RECRUITER', recruiter0, two, [
    own(recruiter0),
  ]),
  caller('Head HR', 'HEAD_HR', hr, one, [fromPolygraph]),
  caller('HR', 'HR', hr, two, [fromPolygraph]),
  caller('Team Lead', 'TEAM_LEAD', lead, one, [submittedTo(lead)]),
  caller('Finance', 'FINANCE', perfUserId(0, 'ADMIN'), [], []),
] as const;

const authOf = ({ role, userId, verticals }: Caller) =>
  buildAuthContext({
    userId: userId as UserId,
    roles: verticals.length
      ? verticals.map((verticalId) => ({ role, verticalId }))
      : [{ role, verticalId: null }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });

const uuids = (ids: readonly string[]) => ids.map((id) => `'${id}'`).join(', ');

function previousApplicationScope({ role, verticals, grants }: Caller) {
  if (role === 'ADMIN') return 'a.deleted_at is null';
  if (!grants.length) return 'false';
  return `a.deleted_at is null and a.vertical_id in (${uuids(verticals)})
    and (a.vertical_id = (select cv.vertical_id from app.candidate cv where cv.id = a.candidate_id)
      or a.closed_at is not null)
    and (${grants.join(' or ')})`;
}

function previousCandidateScope({
  role,
  userId,
  verticals,
  grants,
}: Caller): string {
  if (role === 'ADMIN') return 'true';
  if (!grants.length) return 'false';
  if (role === 'HEAD_RECRUITER')
    return `c.vertical_id in (${uuids(verticals)})`;
  const mine =
    role === 'RECRUITER'
      ? `c.sourcer_id = '${userId}' or c.owner_id = '${userId}' or `
      : '';
  return verticals
    .map(
      (vertical) => `(c.vertical_id = '${vertical}' and (${mine}c.id in (
        select a.candidate_id from app.application a where a.deleted_at is null
        and a.vertical_id = '${vertical}' and ${grants.join(' or ')})))`,
    )
    .join(' or ');
}

const readable = (who: Caller) =>
  `c.deleted_at is null and c.merged_into_id is null and c.purged_at is null and (${previousCandidateScope(who)})`;

async function previousPage(who: Caller, state: 'active' | 'closed') {
  const rows = await db.runtime.unsafe(
    `select a.id, case when ${readable(who)} then c.id end as candidate
     from app.application a join app.candidate c on c.id = a.candidate_id
     where a.vacancy_id = $1 and a.stage ${state === 'active' ? 'in' : 'not in'} ${ACTIVE}
       and ${previousApplicationScope(who)}
     order by a.last_activity_at desc, a.id desc`,
    [hotVacancyId] as ParameterOrJSON<never>[],
  );
  return rows.map((row) => [row.id as string, row.candidate as string | null]);
}

const orm = () => drizzle(db.runtime, { schema });

const PREDICATES = [
  {
    label: 'shared',
    application: vacancyApplicationReadWhere,
    candidate: candidateReadWhere,
  },
  {
    label: 'row',
    application: vacancyApplicationRowReadWhere,
    candidate: candidateRowReadWhere,
  },
] as const;

async function currentPages(
  who: Caller,
  state: 'active' | 'closed',
  predicates: (typeof PREDICATES)[number],
) {
  const auth = authOf(who);
  const rows: [string, string | null][] = [];
  let cursor: { lastActivityAt: string; id: string } | null = null;
  for (;;) {
    const page: Awaited<ReturnType<typeof listVacancyApplications>> =
      await listVacancyApplications(orm(), {
        vacancyId: hotVacancyId,
        scope: predicates.application(auth),
        candidateReadable: predicates.candidate(auth),
        state,
        cursor,
        limit: PAGE,
      });
    rows.push(
      ...page.map((row): [string, string | null] => [row.id, row.candidate.id]),
    );
    const last = page.at(-1);
    if (page.length < PAGE || !last) return rows;
    cursor = { lastActivityAt: last.cursorTime, id: last.id };
  }
}

describe('vacancy application visibility is unchanged by the faster query [PERF-02, STORY-VAC-04-3]', () => {
  it.each(CALLERS)(
    '$label: both lists, the stage counts and the readable candidates match the previous predicates',
    async (who) => {
      const previous = await db.runtime.unsafe(
        `select a.stage, count(*)::integer as count from app.application a
         where a.vacancy_id = $1 and ${previousApplicationScope(who)} group by a.stage`,
        [hotVacancyId] as ParameterOrJSON<never>[],
      );
      const sorted = (rows: readonly Record<string, unknown>[]) =>
        rows.map(({ stage, count }) => `${stage}:${count}`).sort();
      for (const predicates of PREDICATES) {
        for (const state of ['active', 'closed'] as const) {
          const expected = await previousPage(who, state);
          expect(
            await currentPages(who, state, predicates),
            predicates.label,
          ).toEqual(expected);
          expect(expected.length > 0).toBe(who.role !== 'FINANCE');
        }
        const counts = await countVisibleByStage(
          orm(),
          hotVacancyId,
          predicates.application(authOf(who)),
        );
        expect(sorted(counts), predicates.label).toEqual(sorted([...previous]));
      }
      const before = await db.runtime.unsafe(
        `select c.id from app.candidate c where ${readable(who)} order by c.id`,
      );
      for (const { candidate: predicate } of PREDICATES) {
        const current = await orm()
          .select({ id: schema.candidate.id })
          .from(schema.candidate)
          .where(predicate(authOf(who)))
          .orderBy(schema.candidate.id);
        expect(current.map((row) => row.id)).toEqual(
          before.map((row) => row.id),
        );
      }
    },
  );
});
