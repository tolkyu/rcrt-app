import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { candidateSearchKeys } from '../../lib/candidate-search';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { applicationStages } from '../../server/db/schema';
import {
  DEMO_CANDIDATES,
  demoApplicationId,
  demoCandidateId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import { DEMO_VERTICALS, demoId, seedDemo } from '../../server/db/seed/index';
import { seedPerf } from '../../server/db/seed/perf';
import {
  demoVacancyId,
  seedDemoVacancies,
} from '../../server/db/seed/vacancies';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const user = (email: string) => demoId(`user:${email}`);

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
});
afterAll(() => db.drop());

const state = async () => ({
  candidates:
    await db.admin`select to_jsonb(c) as row from app.candidate c order by public_no`,
  applications:
    await db.admin`select to_jsonb(a) as row from app.application a order by id`,
  events:
    await db.admin`select to_jsonb(e) as row from app.entity_event e order by id`,
  pii: await db.admin`select to_jsonb(p) as row from app.entity_event_pii p order by event_id`,
  transfers:
    await db.admin`select to_jsonb(t) as row from app.candidate_vertical_transfer t order by id`,
  sequence:
    await db.admin`select last_value::text as last from app.candidate_public_no_seq`,
});

const one = async (key: string) => {
  const [row] =
    await db.admin`select * from app.candidate where id = ${demoCandidateId(key)}`;
  return row!;
};
const applicationsOf = (key: string) =>
  db.admin`select * from app.application where candidate_id = ${demoCandidateId(key)} order by created_at`;

describe('candidate demo seed [STORY-SEED-3, D138]', () => {
  it('loads 30 candidates with stable numbers and is unchanged by re-runs', async () => {
    const first = await state();
    expect(first.candidates).toHaveLength(30);
    expect(first.candidates.map((r) => [r.row.id, r.row.public_no])).toEqual(
      DEMO_CANDIDATES.map((c, i) => [demoCandidateId(c.key), i + 1]),
    );
    await seedDemoCandidates(db.source);
    expect(await state()).toEqual(first);
  });

  it('covers every stage, both verticals, every owner and the talent pool', async () => {
    const stages =
      await db.admin`select distinct stage from app.application order by 1`;
    expect(stages.map((r) => r.stage)).toEqual([...applicationStages].sort());
    const owners =
      await db.admin`select distinct u.email from app.candidate c join app.app_user u on u.id = c.owner_id order by 1`;
    expect(owners.map((r) => r.email as string).sort()).toEqual([
      'head.recruiter.gambling@demo',
      'recruiter.crypto@demo',
      'recruiter1.gambling@demo',
      'recruiter2.gambling@demo',
    ]);
    const [pool] =
      await db.admin`select count(*)::int as n from app.candidate c where deleted_at is null
      and not exists (select from app.application a where a.candidate_id = c.id)`;
    expect(pool!.n).toBeGreaterThanOrEqual(2);
  });

  it('builds fixture XT: transferred, closed Гемблінг application at Polygraph, new owner', async () => {
    expect(await one('transferred')).toMatchObject({
      vertical_id: DEMO_VERTICALS.crypto,
      owner_id: user('recruiter.crypto@demo'),
      sourcer_id: user('recruiter1.gambling@demo'),
      version: 2,
    });
    const rows = await applicationsOf('transferred');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      vertical_id: DEMO_VERTICALS.gambling,
      vacancy_id: demoVacancyId('vasyl-facebook-senior'),
      stage: 'REJECTED',
      max_stage_reached: 5,
    });
  });

  it('builds fixture XR: routed Vasyl to Taras', async () => {
    const [first, second] = await applicationsOf('routed-chain');
    expect(first).toMatchObject({
      vacancy_id: demoVacancyId('vasyl-facebook-senior'),
      stage: 'REJECTED',
      routed: true,
      max_stage_reached: 3,
    });
    expect(second).toMatchObject({
      vacancy_id: demoVacancyId('taras-facebook'),
      stage: 'SUBMITTED_TO_TL',
      source_type: 'ROUTED',
      routed_from_application_id: demoApplicationId('routed-chain', 0),
      tl_decision: 'PENDING',
    });
  });

  it('builds fixtures XP (day 35 of 90), XN, XA and XD', async () => {
    const [probation] =
      await db.admin`select a.stage, v.probation_days, u.email,
      (${FIXED_CLOCK_ISO}::timestamptz at time zone 'Europe/Kyiv')::date
        - (a.stage_entered_at at time zone 'Europe/Kyiv')::date + 1 as day
      from app.application a join app.vacancy v on v.id = a.vacancy_id join app.app_user u on u.id = a.team_lead_id
      where a.candidate_id = ${demoCandidateId('ihor-bondarenko')}`;
    expect(probation).toEqual({
      stage: 'PROBATION',
      probation_days: 90,
      email: 'vasyl.tl@demo',
      day: 35,
    });
    expect((await applicationsOf('olena-shevchuk'))[0]!.stage).toBe('NEW');
    expect((await applicationsOf('andrii-melnyk'))[0]).toMatchObject({
      stage: 'IN_WORK',
      team_lead_id: user('vasyl.tl@demo'),
    });
    expect((await one('deleted')).deleted_at).toBeInstanceOf(Date);
    const [deleted] =
      await db.admin`select count(*)::int as n from app.candidate where deleted_at is not null`;
    expect(deleted!.n).toBe(1);
  });

  it('copies the vacancy fields and sets tl_decision from SUBMITTED_TO_TL on', async () => {
    const bad =
      await db.admin`select a.id from app.application a join app.vacancy v on v.id = a.vacancy_id
      where a.position_id is distinct from v.position_id or a.team_lead_id is distinct from v.team_lead_id
        or (a.max_stage_reached >= 3) <> (a.tl_decision is not null)`;
    expect(bad).toEqual([]);
  });

  it('records a chain that ends at the stored stage, with the allowed event types only', async () => {
    const types =
      await db.admin`select distinct type from app.entity_event where candidate_id is not null order by 1`;
    expect(types.map((r) => r.type)).toEqual([
      'application.created',
      'application.stage_changed',
      'candidate.deleted',
      'candidate.vertical_transferred',
    ]);
    const bad = await db.admin`
      with chain as (
        select e.*, lag(e.payload->>'to') over w as previous, row_number() over w as n,
          row_number() over (partition by e.application_id order by e.id desc) as tail
        from app.entity_event e where e.application_id is not null
        window w as (partition by e.application_id order by e.id)
      )
      select c.id from chain c join app.application a on a.id = c.application_id
      where (c.n = 1) <> (c.type = 'application.created')
        or (c.tail = 1 and c.type = 'application.stage_changed' and c.payload->>'to' <> a.stage)
        or (c.n > 2 and c.payload->>'from' <> c.previous)
        or c.candidate_id <> a.candidate_id or c.vacancy_id <> a.vacancy_id or c.vertical_id <> a.vertical_id`;
    expect(bad).toEqual([]);
  });

  it('never names another application or vacancy in an event payload [N-6]', async () => {
    const bad =
      await db.admin`select e.id from app.entity_event e, app.application a
      where e.application_id is not null
        and ((a.id <> e.application_id and position(a.id::text in e.payload::text) > 0)
          or (a.vacancy_id <> e.vacancy_id and position(a.vacancy_id::text in e.payload::text) > 0))`;
    expect(bad).toEqual([]);
  });

  it('uses synthetic contacts and leaks none of them into events or audit details [N-7]', async () => {
    const rows =
      await db.admin`select full_name, email, phone_e164, telegram_normalized, linkedin_url from app.candidate`;
    for (const row of rows) {
      expect(row.email).toMatch(/@example\.com$/);
      expect(row.phone_e164).toMatch(/^\+38067000\d{4}$/);
      expect(row.telegram_normalized).toMatch(/^demo_cand_\d{4}$/);
      expect(row.linkedin_url).toMatch(
        /^https:\/\/linkedin\.com\/in\/demo-candidate-\d{4}$/,
      );
    }
    const [text] =
      await db.admin`select (select string_agg(payload::text, ' ') from app.entity_event)
      || coalesce((select string_agg(concat(details, before, after), ' ') from app.audit_log), '') as all`;
    const haystack = text!.all as string;
    expect(haystack.length).toBeGreaterThan(1_000);
    for (const value of rows.flatMap((r) => Object.values(r) as string[]))
      expect(haystack.includes(value)).toBe(false);
  });

  it('stores the shared fold keys and millisecond timestamps before the fixed clock', async () => {
    const rows = await db.admin`select * from app.candidate`;
    for (const r of rows)
      expect({
        searchName: r.search_name,
        searchContacts: r.search_contacts,
      }).toEqual(
        candidateSearchKeys({
          fullName: r.full_name,
          emailNormalized: r.email_normalized,
          phoneE164: r.phone_e164,
          telegramNormalized: r.telegram_normalized,
        }),
      );
    const bad =
      await db.admin`select at from (select last_activity_at as at from app.candidate
      union all select updated_at from app.candidate
      union all select occurred_at from app.entity_event
      union all select stage_entered_at from app.application) t
      where at > ${FIXED_CLOCK_ISO}::timestamptz or date_trunc('milliseconds', at) <> at`;
    expect(bad).toEqual([]);
  });

  it.each([
    ['demo', seedDemoCandidates],
    ['perf', seedPerf],
  ])(
    'the %s seed refuses a hosted target and non-demo users',
    async (_, seed) => {
      await expect(
        seed({
          ...db.source,
          DATABASE_URL:
            'postgresql://app_rw:secret@db.example.supabase.co:5432/postgres',
          DATABASE_MIGRATION_URL:
            'postgresql://postgres:secret@db.example.supabase.co:5432/postgres',
        }),
      ).rejects.toThrow(/Local database tooling requires/);
      const id = demoId('real-user');
      await db.admin`insert into app.app_user (id, email, full_name) values (${id}, 'real@example.com', 'Справжня Людина')`;
      try {
        await expect(seed(db.source)).rejects.toThrow(/non-demo users/);
      } finally {
        await db.admin`delete from app.app_user where id = ${id}`;
      }
    },
  );
});
