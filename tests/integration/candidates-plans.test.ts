import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { containsPattern, foldSearch } from '../../lib/candidate-search';
import {
  perfId,
  perfUserId,
  perfVerticalId,
  seedPerf,
} from '../../server/db/seed/perf';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedPerf(db.source);
}, 300_000);
afterAll(() => db.drop());

async function plan(query: string): Promise<{ text: string; ms: number }> {
  const rows = await db.runtime.unsafe(`explain (analyze, buffers) ${query}`);
  const text = rows.map((row) => row['QUERY PLAN'] as string).join('\n');
  return { text, ms: Number(/Execution Time: ([\d.]+) ms/.exec(text)?.[1]) };
}

const V = `'${perfVerticalId(0)}'::uuid`;
const REC = `'${perfUserId(0, 'RECRUITER', 0)}'::uuid`;
const LEAD = `'${perfUserId(0, 'TEAM_LEAD', 0)}'::uuid`;
/** ADR-021 §Scope builders, spelled out: the repository predicates arrive with the read API. */
const scopes: Record<string, string> = {
  Admin: 'true',
  'Head Recruiter': `c.vertical_id in (${V})`,
  Recruiter: `c.vertical_id in (${V}) and (c.sourcer_id = ${REC} or c.owner_id = ${REC} or c.id in (
    select a.candidate_id from app.application a where (a.owner_id = ${REC} or a.sourcer_id = ${REC})
    and a.vertical_id in (${V}) and a.deleted_at is null))`,
  'Head Recruiter, two verticals': `c.vertical_id in (${V}, '${perfVerticalId(1)}'::uuid)`,
  HR: `c.vertical_id in (${V}) and c.id in (select a.candidate_id from app.application a
    where a.vertical_id in (${V}) and a.max_stage_reached >= 5 and a.deleted_at is null)`,
  'Team Lead': `c.vertical_id in (${V}) and c.id in (select a.candidate_id from app.application a
    where a.vertical_id in (${V}) and a.team_lead_id = ${LEAD} and a.max_stage_reached >= 3 and a.deleted_at is null)`,
};
const contactScopes = [
  'Admin',
  'Head Recruiter',
  'Head Recruiter, two verticals',
  'Recruiter',
  'HR',
];
const list = (where: string) =>
  `select c.id, c.public_no, c.full_name, c.last_activity_at from app.candidate c
   where c.deleted_at is null and ${where} order by c.last_activity_at desc, c.id desc limit 51`;
const NAME = `'${containsPattern(foldSearch('Тарас Ґудзь'))}'`;
const PHONE = `'${containsPattern('380670034567')}'`;

describe('perf seed volumes [PERF-01, ADR-021 §Seed]', () => {
  it('loads the C1 tables at the agreed size and statistics are fresh', async () => {
    const [n] = await db.admin`select
      (select count(*) from app.vertical)::int as verticals,
      (select count(*) from app.vacancy)::int as vacancies,
      (select count(*) from app.candidate)::int as candidates,
      (select count(*) from app.candidate where deleted_at is not null)::int as deleted,
      (select count(*) from app.candidate where purged_at is not null)::int as purged,
      (select count(*) from app.application)::int as applications,
      (select count(*) from app.application where closed_at is null)::int as active,
      (select count(*) from app.application where source_type = 'ROUTED')::int as routed,
      (select count(*) from app.candidate_vertical_transfer)::int as transfers,
      (select count(*) from app.entity_event)::int as events,
      (select count(*) from pg_stats where schemaname = 'app' and tablename = 'candidate')::int as stats`;
    expect(n).toMatchObject({
      verticals: 10,
      vacancies: 2_000,
      candidates: 50_000,
      deleted: 2_500,
      purged: 500,
      applications: 65_000,
      active: 20_000,
      routed: 5_000,
      transfers: 500,
    });
    expect(n!.events).toBeGreaterThan(190_000);
    expect(n!.events).toBeLessThan(210_000);
    expect(n!.stats).toBeGreaterThan(0);
  });

  it('is a no-op on a loaded database', async () => {
    const count = () =>
      db.admin`select count(*)::int as n, max(public_no)::int as last from app.candidate`;
    const before = await count();
    await seedPerf(db.source);
    expect(await count()).toEqual(before);
  }, 60_000);
});

describe('C1 query plans at PERF-01 volume [ADR-021 gate, SEC-POS-01]', () => {
  it('extracts Cyrillic trigrams in this database locale', async () => {
    const [row] = await db.admin`select cardinality(show_trgm('ґудзь')) as n`;
    expect(row!.n).toBeGreaterThan(0);
  });

  it.each(Object.keys(scopes))(
    '%s: a Cyrillic name search reads IDX-16',
    async (role) => {
      const where = contactScopes.includes(role)
        ? `(c.search_name like ${NAME} or (c.search_contacts like ${NAME} and ${scopes[role]}))`
        : `c.search_name like ${NAME}`;
      const { text, ms } = await plan(list(`${scopes[role]} and ${where}`));
      expect(text).toContain('Bitmap Index Scan on candidate_search_name_idx');
      expect(text).not.toContain('Seq Scan on candidate');
      expect(ms).toBeLessThan(150);
    },
  );

  it.each(contactScopes)('%s: a phone search reads IDX-16c', async (role) => {
    const { text, ms } = await plan(
      list(
        `${scopes[role]} and c.search_contacts like ${PHONE} and ${scopes[role]}`,
      ),
    );
    expect(text).toContain(
      'Bitmap Index Scan on candidate_search_contacts_idx',
    );
    expect(ms).toBeLessThan(150);
  });

  it.each(Object.keys(scopes))(
    '%s: list and filters stay in budget',
    async (role) => {
      const vacancy = `'${perfId('vacancy:5')}'::uuid`;
      const filters: Record<string, string> = {
        none: 'true',
        stage: `exists (select from app.application a where a.candidate_id = c.id and a.stage = any('{TL_INTERVIEW}'::text[]) and a.deleted_at is null)`,
        vacancy: `exists (select from app.application a where a.candidate_id = c.id and a.vacancy_id = ${vacancy} and a.deleted_at is null)`,
        vertical: `c.vertical_id = ${V}`,
        owner: `c.owner_id = ${REC}`,
        source: `c.source_channel = any('{DJINNI}'::text[])`,
        tags: `c.tags && array['TikTok','SQL']`,
        pool: `not exists (select from app.application a where a.candidate_id = c.id and a.deleted_at is null
        and a.stage in ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION'))`,
      };
      for (const [name, where] of Object.entries(filters)) {
        const { ms } = await plan(list(`${scopes[role]} and ${where}`));
        expect(ms, `${role} ${name}`).toBeLessThan(150);
      }
    },
  );

  it('reads the card applications, the history and the merged ids by index', async () => {
    const id = `'${perfId('candidate:7')}'::uuid`;
    for (const [query, index] of [
      [
        `select id, stage from app.application a where a.candidate_id = ${id} and a.deleted_at is null order by a.created_at desc`,
        'application_candidate_idx',
      ],
      [
        `select id, type from app.entity_event where candidate_id = any(array[${id}]) order by occurred_at desc, id desc limit 31`,
        'entity_event_candidate_idx',
      ],
      [
        `select id from app.candidate where merged_into_id = ${id}`,
        'candidate_merged_into_idx',
      ],
    ] as const) {
      const { text, ms } = await plan(query);
      expect(text).toContain(index);
      expect(ms).toBeLessThan(50);
    }
  });
});
