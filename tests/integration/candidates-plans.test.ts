import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { PgDialect } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { historyTypes } from '../../lib/candidate-history';
import { parseCandidateSearch } from '../../lib/candidate-search';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import {
  candidateListQuerySchema,
  type CandidateFilters,
} from '../../lib/schemas/candidate';
import {
  candidateCardScopes,
  candidateEventReadWhere,
  declineReasonReadWhere,
  offerFileEventReadWhere,
  candidateListScopes,
  applicationReadWhere,
  candidateReadWhere,
  candidateRowReadWhere,
  candidateSearchWhere,
  findVisibleCandidateOrThrow,
  seesCandidatePool,
} from '../../server/authz/candidate-scope';
import { commentScopes } from '../../server/authz/comment-scope';
import { readsScreening } from '../../server/authz/application-screening';
import { buildAuthContext } from '../../server/authz/context';
import { vacancyListWhere } from '../../server/authz/vacancy-scope';
import type { UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { vacancyReadWhere } from '../../server/authz/vacancy-scope';
import { calendarRowsQuery } from '../../server/repositories/calendar';
import {
  candidateEventsQuery,
  candidateStageEventsQuery,
} from '../../server/repositories/candidate-history';
import { trigramSchemaOf } from '../../server/repositories/trigram-schema';
import { paletteVacanciesQuery } from '../../server/repositories/vacancy';
import { listCandidatePage } from '../../server/services/candidate';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { candidateCardApplicationsQuery } from '../../server/repositories/candidate-card-application';
import {
  candidateCardRowQuery,
  candidateListQuery,
  candidateOwnersQuery,
  candidateVacanciesQuery,
  paletteCandidatesQuery,
} from '../../server/repositories/candidate';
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
const listIndex: Record<string, string | string[]> = {
  'Head Recruiter': 'candidate_vertical_activity_idx',
  Recruiter: ['candidate_vertical_activity_idx', 'application_owner_idx'],
  HR: ['candidate_vertical_activity_idx', 'application_vertical_stage_idx'],
  'Team Lead': 'application_team_lead_idx',
};

function expectIndex(text: string, index: string | string[], label: string) {
  const used = [
    ...text.matchAll(/(?:Scan on|using) (\w+_(?:idx|uq|pkey))/g),
  ].map((m) => m[1]);
  const accepted = [index].flat();
  expect(
    accepted.some((name) => used.includes(name)),
    `${label}: expected ${accepted.join(' or ')}\n${text}`,
  ).toBe(true);
}

const INDEXES: Record<string, string> = {
  application_active_in_group_uq:
    "UNIQUE btree (candidate_id, position_id) WHERE ((deleted_at IS NULL) AND (stage = ANY (ARRAY['NEW'::text, 'IN_WORK'::text, 'SUBMITTED_TO_TL'::text, 'TL_INTERVIEW'::text, 'POLYGRAPH'::text, 'OFFER'::text, 'PROBATION'::text])))",
  application_bonus_hiring_idx:
    "btree (id) WHERE ((bonus_amount_minor IS NOT NULL) AND (stage = ANY (ARRAY['OFFER'::text, 'PROBATION'::text, 'PROBATION_PASSED'::text])))",
  application_board_owner_idx:
    "btree (owner_id, stage, stage_entered_at DESC, id DESC) WHERE ((deleted_at IS NULL) AND (stage = ANY (ARRAY['NEW'::text, 'IN_WORK'::text, 'SUBMITTED_TO_TL'::text, 'TL_INTERVIEW'::text, 'POLYGRAPH'::text, 'OFFER'::text, 'PROBATION'::text])))",
  application_board_sourcer_idx:
    "btree (sourcer_id, stage, stage_entered_at DESC, id DESC) WHERE ((deleted_at IS NULL) AND (stage = ANY (ARRAY['NEW'::text, 'IN_WORK'::text, 'SUBMITTED_TO_TL'::text, 'TL_INTERVIEW'::text, 'POLYGRAPH'::text, 'OFFER'::text, 'PROBATION'::text])))",
  application_board_team_lead_idx:
    "btree (team_lead_id, stage, stage_entered_at DESC, id DESC) WHERE ((deleted_at IS NULL) AND (stage = ANY (ARRAY['NEW'::text, 'IN_WORK'::text, 'SUBMITTED_TO_TL'::text, 'TL_INTERVIEW'::text, 'POLYGRAPH'::text, 'OFFER'::text, 'PROBATION'::text])) AND (max_stage_reached >= 3))",
  application_board_vertical_idx:
    "btree (vertical_id, stage, stage_entered_at DESC, id DESC) WHERE ((deleted_at IS NULL) AND (stage = ANY (ARRAY['NEW'::text, 'IN_WORK'::text, 'SUBMITTED_TO_TL'::text, 'TL_INTERVIEW'::text, 'POLYGRAPH'::text, 'OFFER'::text, 'PROBATION'::text])))",
  application_candidate_idx:
    'btree (candidate_id, created_at DESC) WHERE (deleted_at IS NULL)',
  application_handover_due_idx:
    'btree (handover_due_at) WHERE ((handover_at IS NULL) AND (handover_due_at IS NOT NULL))',
  application_handover_offer_idx:
    'btree (owner_id, closed_at) WHERE ((handover_offer IS NOT NULL) AND (deleted_at IS NULL))',
  application_id_vertical_uq: 'UNIQUE btree (id, vertical_id)',
  application_owner_idx:
    'btree (owner_id, candidate_id) WHERE (deleted_at IS NULL)',
  application_pkey: 'UNIQUE btree (id)',
  application_routed_from_uq:
    'UNIQUE btree (routed_from_application_id) WHERE (routed_from_application_id IS NOT NULL)',
  application_sourcer_idx:
    'btree (sourcer_id, created_at DESC, id DESC, candidate_id) WHERE (deleted_at IS NULL)',
  application_team_lead_idx:
    'btree (team_lead_id, candidate_id) WHERE ((deleted_at IS NULL) AND (max_stage_reached >= 3))',
  application_tl_recorded_idx:
    'btree (team_lead_id, tl_decided_at DESC) WHERE ((deleted_at IS NULL) AND (tl_decided_by <> team_lead_id))',
  application_tl_rejection_idx:
    'btree (candidate_id, position_id) INCLUDE (team_lead_id, tl_rejected_at) WHERE (tl_rejected_at IS NOT NULL)',
  application_vacancy_activity_idx:
    'btree (vacancy_id, last_activity_at DESC, id DESC) WHERE (deleted_at IS NULL)',
  application_vacancy_stage_idx:
    'btree (vacancy_id, stage, stage_entered_at DESC, id DESC) WHERE (deleted_at IS NULL)',
  application_vertical_stage_idx:
    'btree (vertical_id, max_stage_reached, candidate_id) WHERE (deleted_at IS NULL)',
  candidate_deleted_idx:
    'btree (vertical_id, deleted_at DESC, id DESC) WHERE (deleted_at IS NOT NULL)',
  candidate_email_uq:
    'UNIQUE btree (email_normalized) WHERE ((deleted_at IS NULL) AND (purged_at IS NULL) AND (email_normalized IS NOT NULL))',
  candidate_linkedin_uq:
    'UNIQUE btree (linkedin_normalized) WHERE ((deleted_at IS NULL) AND (purged_at IS NULL) AND (linkedin_normalized IS NOT NULL))',
  candidate_merged_into_idx:
    'btree (merged_into_id) WHERE (merged_into_id IS NOT NULL)',
  candidate_owner_activity_idx:
    'btree (owner_id, last_activity_at DESC, id DESC) WHERE (deleted_at IS NULL)',
  candidate_phone_uq:
    'UNIQUE btree (phone_e164) WHERE ((deleted_at IS NULL) AND (purged_at IS NULL) AND (phone_e164 IS NOT NULL))',
  candidate_photo_file_uq: 'UNIQUE btree (photo_file_id)',
  candidate_pkey: 'UNIQUE btree (id)',
  candidate_public_no_uq: 'UNIQUE btree (public_no)',
  candidate_search_contacts_idx:
    'gin (search_contacts gin_trgm_ops) WHERE (deleted_at IS NULL)',
  candidate_search_name_idx:
    'gin (search_name gin_trgm_ops) WHERE (deleted_at IS NULL)',
  candidate_sourcer_activity_idx:
    'btree (sourcer_id, last_activity_at DESC, id DESC) WHERE (deleted_at IS NULL)',
  candidate_tags_idx: 'gin (tags) WHERE (deleted_at IS NULL)',
  candidate_telegram_uq:
    'UNIQUE btree (telegram_normalized) WHERE ((deleted_at IS NULL) AND (purged_at IS NULL) AND (telegram_normalized IS NOT NULL))',
  candidate_vertical_activity_idx:
    'btree (vertical_id, last_activity_at DESC, id DESC) WHERE (deleted_at IS NULL)',
  candidate_vertical_transfer_candidate_idx:
    'btree (candidate_id, transferred_at DESC)',
  candidate_vertical_transfer_event_uq: 'UNIQUE btree (event_id)',
  candidate_vertical_transfer_pkey: 'UNIQUE btree (id)',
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
const PHONE = `'${containsPattern('380000034567')}'`;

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

  it('holds only undialable phones and synthetic handles [N-7, SEC B-1]', async () => {
    const bad =
      await db.admin`select id from app.candidate where purged_at is null and not (
      phone ~ '^[+]38000[0-9]{7}$' and phone_e164 = phone
      and email ~ '^demo[.]candidate[.][0-9]{5}@example[.]com$'
      and telegram_normalized ~ '^demo_cand_[0-9]{5}$'
      and linkedin_url ~ '^https://linkedin[.]com/in/demo-candidate-[0-9]{5}$')`;
    expect(bad).toEqual([]);
  });

  it('routes from POSITION applications and gives every rejection its reason [ROUTE-08]', async () => {
    const [row] = await db.admin`select
      (select count(*) from app.application where routed and source_type <> 'POSITION')::int as routed,
      (select count(*) from app.entity_event e join app.application a on a.id = e.application_id
        where e.type = 'application.created' and e.payload->>'sourceType' <> a.source_type)::int as created,
      (select count(*) from app.entity_event e join app.application a on a.id = e.application_id
        where e.payload->>'to' = 'REJECTED'
          and e.payload->>'reasonCode' is distinct from a.closed_reason_code)::int as reasons`;
    expect(row).toEqual({ routed: 0, created: 0, reasons: 0 });
  });

  it('copies the vacancy position and routes within one position [ROUTE-01, ROUTE-08]', async () => {
    const bad = await db.admin`select a.id from app.application a
      join app.vacancy v on v.id = a.vacancy_id
      left join app.application source on source.id = a.routed_from_application_id
      left join app.vacancy source_vacancy on source_vacancy.id = source.vacancy_id
      where a.position_id is distinct from v.position_id
        or (a.source_type = 'ROUTED' and (source.id is null or source.position_id <> a.position_id
          or source_vacancy.position_id <> v.position_id or source.vacancy_id = a.vacancy_id))`;
    expect(bad).toEqual([]);
  });

  it('derives the transfer ids from the candidate', async () => {
    const [row] =
      await db.admin`select id from app.candidate_vertical_transfer where candidate_id = ${perfId('candidate:9')}`;
    expect(row).toEqual({ id: perfId('transfer:9') });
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
    '%s: the selective list cases read the designed indexes',
    async (role) => {
      const vacancy = `'${perfId('vacancy:5')}'::uuid`;
      const open = `a.candidate_id = c.id and a.deleted_at is null`;
      const filters: Record<string, [string, string | string[] | null]> = {
        none: ['true', listIndex[role] ?? null],
        stage: [
          `exists (select from app.application a where ${open} and a.stage = any('{TL_INTERVIEW}'::text[]))`,
          [
            'application_active_in_group_uq',
            'application_candidate_idx',
            'application_vacancy_stage_idx',
            'application_vertical_stage_idx',
          ],
        ],
        vacancy: [
          `exists (select from app.application a where ${open} and a.vacancy_id = ${vacancy})`,
          ['application_vacancy_stage_idx', 'application_vacancy_activity_idx'],
        ],
        vertical: [
          `c.vertical_id = ${V}`,
          [
            'candidate_vertical_activity_idx',
            ...[listIndex[role] ?? []].flat(),
          ],
        ],
        owner: [`c.owner_id = ${REC}`, 'candidate_owner_activity_idx'],
        source: [`c.source_channel = any('{DJINNI}'::text[])`, null],
        tags: [`c.tags && array['TikTok','SQL']`, null],
        pool: [
          `not exists (select from app.application a where ${open}
            and a.stage in ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION'))
            and not exists (select from app.application a where ${open} and a.stage = 'PROBATION_PASSED'
              and not exists (select from app.application n where n.candidate_id = a.candidate_id and n.deleted_at is null
                and (n.created_at, n.id) > (a.created_at, a.id)))`,
          'application_active_in_group_uq',
        ],
      };
      for (const [name, [where, index]] of Object.entries(filters)) {
        const { ms, text } = await plan(list(`${scopes[role]} and ${where}`));
        if (index !== null) expectIndex(text, index, `${role} ${name}`);
        expect(ms, `${role} ${name}`).toBeLessThan(150);
      }
    },
  );

  const candidateId = `'${perfId('candidate:9')}'::uuid`;
  it.each<[string, string, string]>([
    [
      'card applications',
      `select id, stage from app.application where candidate_id = ${candidateId} and deleted_at is null order by created_at desc`,
      'application_candidate_idx',
    ],
    [
      'history',
      `select id, type from app.entity_event where candidate_id = any(array[${candidateId}]) order by occurred_at desc, id desc limit 31`,
      'entity_event_candidate_idx',
    ],
    [
      'merged ids',
      `select id from app.candidate where merged_into_id = ${candidateId}`,
      'candidate_merged_into_idx',
    ],
    [
      'transfers',
      `select id from app.candidate_vertical_transfer where candidate_id = ${candidateId} order by transferred_at desc`,
      'candidate_vertical_transfer_candidate_idx',
    ],
    [
      'transfer of an event',
      `select id from app.candidate_vertical_transfer where event_id = 1`,
      'candidate_vertical_transfer_event_uq',
    ],
    [
      'public number',
      `select id from app.candidate where public_no = 77`,
      'candidate_public_no_uq',
    ],
    [
      'photo owner',
      `select id from app.candidate where photo_file_id = ${candidateId}`,
      'candidate_photo_file_uq',
    ],
    [
      'dedupe email',
      `select id from app.candidate where email_normalized = 'demo.candidate.10009@example.com' and deleted_at is null and purged_at is null`,
      'candidate_email_uq',
    ],
    [
      'dedupe phone',
      `select id from app.candidate where phone_e164 = '+380000010009' and deleted_at is null and purged_at is null`,
      'candidate_phone_uq',
    ],
    [
      'dedupe telegram',
      `select id from app.candidate where telegram_normalized = 'demo_cand_10009' and deleted_at is null and purged_at is null`,
      'candidate_telegram_uq',
    ],
    [
      'dedupe linkedin',
      `select id from app.candidate where linkedin_normalized = 'linkedin.com/in/demo-candidate-10009' and deleted_at is null and purged_at is null`,
      'candidate_linkedin_uq',
    ],
    [
      'rare tag',
      `select id from app.candidate c where tags && array['Рідкісний'] and deleted_at is null`,
      'candidate_tags_idx',
    ],
    [
      'sourcer list',
      list(`c.sourcer_id = ${REC}`),
      'candidate_sourcer_activity_idx',
    ],
    [
      'deleted archive',
      `select id from app.candidate where vertical_id = ${V} and deleted_at is not null order by deleted_at desc, id desc limit 51`,
      'candidate_deleted_idx',
    ],
    [
      'owner applications',
      `select candidate_id from app.application where owner_id = ${REC} and deleted_at is null`,
      'application_owner_idx',
    ],
    [
      'sourcer applications',
      `select id from app.application where sourcer_id = ${REC} and deleted_at is null order by created_at desc, id desc limit 51`,
      'application_sourcer_idx',
    ],
    [
      'team lead applications',
      `select candidate_id from app.application where team_lead_id = ${LEAD} and max_stage_reached >= 3 and deleted_at is null`,
      'application_team_lead_idx',
    ],
    [
      'polygraph and later',
      `select candidate_id from app.application where vertical_id = ${V} and max_stage_reached >= 5 and deleted_at is null`,
      'application_vertical_stage_idx',
    ],
  ])('%s reads its index', async (_, query, index) => {
    const { text, ms } = await plan(query);
    expectIndex(text, index, query);
    expect(ms).toBeLessThan(50);
  });

  it('defines exactly the C1 indexes: keys, direction, predicate, uniqueness', async () => {
    const rows =
      await db.admin`select indexname, indexdef from pg_indexes where schemaname = 'app'
      and tablename in ('candidate', 'application', 'candidate_vertical_transfer')`;
    const actual = rows.map((r) => {
      const definition = r.indexdef as string;
      const unique = definition.startsWith('CREATE UNIQUE ') ? 'UNIQUE ' : '';
      return [
        r.indexname as string,
        unique + definition.replace(/^.*? USING /, ''),
      ];
    });
    expect(Object.fromEntries(actual)).toEqual(INDEXES);
  });
});

describe('Phase 3.1 board and finalizer statements at PERF-01 volume [ADR-024 §13, PIPE-07]', () => {
  const column = (scope: string, stage: string, extra = '') =>
    `select a.id, a.candidate_id, a.stage_entered_at from app.application a
     where ${scope} and a.deleted_at is null and a.stage = '${stage}'${extra}
     order by a.stage_entered_at desc, a.id desc limit 21`;
  const capped = (scope: string, stage: string) =>
    `select count(*) from (select 1 from app.application a
     where ${scope} and a.deleted_at is null and a.stage = '${stage}' limit 1000) c`;
  const keyset =
    " and (a.stage_entered_at, a.id) < ('2026-11-01T00:00:00Z'::timestamptz, 'ffffffff-ffff-4fff-bfff-ffffffffffff'::uuid)";

  it.each([
    [
      'vertical NEW column',
      column(`a.vertical_id = ${V}`, 'NEW'),
      'application_board_vertical_idx',
    ],
    [
      'vertical IN_WORK column',
      column(`a.vertical_id = ${V}`, 'IN_WORK'),
      'application_board_vertical_idx',
    ],
    [
      'vertical keyset page',
      column(`a.vertical_id = ${V}`, 'NEW', keyset),
      'application_board_vertical_idx',
    ],
    [
      'vertical column count capped at 1000',
      capped(`a.vertical_id = ${V}`, 'NEW'),
      'application_board_vertical_idx',
    ],
    [
      'owner column',
      column(`a.owner_id = ${REC}`, 'NEW'),
      'application_board_owner_idx',
    ],
    [
      'sourcer column',
      column(`a.sourcer_id = ${REC}`, 'NEW'),
      'application_board_sourcer_idx',
    ],
    [
      'Team Lead column',
      column(
        `a.team_lead_id = ${LEAD}`,
        'SUBMITTED_TO_TL',
        ' and a.max_stage_reached >= 3',
      ),
      'application_board_team_lead_idx',
    ],
    [
      'Team Lead column count capped at 1000',
      capped(
        `a.team_lead_id = ${LEAD} and a.max_stage_reached >= 3`,
        'SUBMITTED_TO_TL',
      ),
      'application_board_team_lead_idx',
    ],
    [
      'hand-over finalizer batch',
      `select id from app.application where handover_at is null and handover_due_at is not null
       and handover_due_at <= '2026-12-01T00:00:00Z' order by handover_due_at limit 500`,
      'application_handover_due_idx',
    ],
  ])('%s reads its index and runs under 40 ms', async (name, query, index) => {
    const { text, ms } = await plan(query);
    expectIndex(text, index, name);
    expect(text).not.toMatch(/Seq Scan on application/);
    expect(ms).toBeLessThan(40);
  });

  it('reads the screening interview of one application by its index', async () => {
    const [row] = await db.admin`select application_id from app.interview
      where status = 'COMPLETED' order by application_id limit 1`;
    const { text, ms } = await plan(
      `select id, status, scheduled_at from app.interview where application_id = '${row!.application_id}' order by scheduled_at desc limit 1`,
    );
    expectIndex(
      text,
      ['interview_application_idx', 'interview_open_uq'],
      'interview',
    );
    expect(ms).toBeLessThan(10);
  });

  it('holds thousands of cards in the NEW board column and seeds one screening per screened application', async () => {
    const [size] = await db.admin`select
      max(n) filter (where stage = 'NEW')::int as new_column,
      max(n) filter (where stage = 'IN_WORK')::int as in_work_column
      from (select stage, count(*) as n from app.application
        where deleted_at is null and vertical_id = ${perfVerticalId(0)} group by stage) c`;
    expect(size!.new_column).toBeGreaterThan(1000);
    expect(size!.in_work_column).toBeGreaterThan(100);
    const [screening] =
      await db.admin`select count(*)::int as n from app.interview
      where kind = 'SCREENING'`;
    const [expected] =
      await db.admin`select count(*)::int as n from app.application a
      where a.max_stage_reached >= 2 and a.source_type <> 'ROUTED'`;
    expect(screening!.n).toBe(expected!.n);
  });
});

describe('Phase 3.2 interview, and reschedule statements at PERF-01 volume [ADR-025 §12, PIPE-05, RESCH-01]', () => {
  let applicationId: string;
  let verticalId: string;
  beforeAll(async () => {
    const [row] = await db.admin`select a.id, a.vertical_id
      from app.reschedule_request r
      join app.application a on a.id = r.application_id
      where r.status = 'PENDING_RECRUITER' order by a.id limit 1`;
    applicationId = row!.id as string;
    verticalId = row!.vertical_id as string;
  });

  it('seeds follow-ups that agree with their interviews', async () => {
    const [row] = await db.admin`select
      (select count(*) from app.reschedule_request)::int as requests,
      (select count(*) from app.interview i where i.kind = 'TL_INTERVIEW'
        and (i.status = 'RESCHEDULE_PENDING') <> exists (select 1 from app.reschedule_request r
          where r.interview_id = i.id and r.status in ('PENDING_RECRUITER', 'PENDING_TL')))::int as mismatched`;
    expect(row!.requests).toBeGreaterThan(1500);
    expect(row!.mismatched).toBe(0);
    const statuses = await db.admin`select distinct status
      from app.reschedule_request order by 1`;
    expect(statuses.map((r) => r.status)).toEqual([
      'CANCELLED',
      'CONFIRMED',
      'PENDING_RECRUITER',
      'PENDING_TL',
    ]);
  });

  const calendar = (from: string, to: string, extra = '') =>
    `select i.id, i.scheduled_at from app.interview i
     join app.application a on a.id = i.application_id
     where i.status <> 'CANCELLED' and i.scheduled_at >= '${from}' and i.scheduled_at < '${to}'
       and a.deleted_at is null${extra} order by i.scheduled_at, i.id limit 501`;

  it.each([
    [
      'calendar week of all verticals',
      () => calendar('2026-11-16', '2026-11-23'),
      ['interview_calendar_idx'],
    ],
    [
      'calendar 42 days of one vertical',
      () =>
        calendar(
          '2026-11-09',
          '2026-12-21',
          ` and a.vertical_id = '${verticalId}'`,
        ),
      ['interview_calendar_idx'],
    ],
    [
      'card interview and pending request',
      () => `select a.id, i.id, r.id from app.application a
        left join lateral (select id from app.interview where application_id = a.id
          and kind = 'TL_INTERVIEW' order by scheduled_at desc limit 1) i on true
        left join lateral (select id from app.reschedule_request where interview_id = i.id
          and status in ('PENDING_RECRUITER', 'PENDING_TL')) r on true
        where a.id = '${applicationId}'`,
      ['interview_application_idx', 'reschedule_pending_uq'],
    ],
    [
      'request count of one application',
      () =>
        `select count(*) from app.reschedule_request where application_id = '${applicationId}'`,
      ['reschedule_application_idx'],
    ],
    [
      'pending requests of the task arms',
      () => `select application_id from app.reschedule_request
        where status in ('PENDING_RECRUITER', 'PENDING_TL')`,
      [/reschedule_pending_(idx|uq)/],
    ],
  ])(
    '%s reads its indexes and runs under 100 ms',
    async (_, query, indexes) => {
      const { text, ms } = await plan(query());
      for (const index of indexes) expect(text).toMatch(index);
      expect(text).not.toMatch(/Seq Scan on (interview|reschedule_request)\b/);
      expect(ms).toBeLessThan(100);
    },
  );
});

describe('C1 read API statements at PERF-01 volume [ADR-021 gate, PERF-02]', () => {
  const dialect = new PgDialect();
  const as = (role: string, id: string, verticals = [0]) =>
    buildAuthContext({
      userId: id as UserId,
      roles: verticals.map((v) => ({ role, verticalId: perfVerticalId(v) })),
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    });
  const callers = {
    Admin: buildAuthContext({
      userId: perfUserId(0, 'ADMIN') as UserId,
      roles: [{ role: 'ADMIN', verticalId: null }],
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    'Head Recruiter': as('HEAD_RECRUITER', perfUserId(0, 'HEAD_RECRUITER')),
    Recruiter: as('RECRUITER', perfUserId(0, 'RECRUITER', 0)),
    HR: as('HR', perfUserId(0, 'HR', 0)),
    'Team Lead': as('TEAM_LEAD', perfUserId(0, 'TEAM_LEAD', 0)),
    'Recruiter, two verticals': as(
      'RECRUITER',
      perfUserId(0, 'RECRUITER', 0),
      [0, 1],
    ),
    'HR, two verticals': as('HR', perfUserId(0, 'HR', 0), [0, 1]),
    'Head HR, two verticals': as('HEAD_HR', perfUserId(0, 'HR', 0), [0, 1]),
    'Team Lead, two verticals': as(
      'TEAM_LEAD',
      perfUserId(0, 'TEAM_LEAD', 0),
      [0, 1],
    ),
  };
  const run = async (statement: ReturnType<typeof candidateListQuery>) => {
    const { sql, params } = dialect.sqlToQuery(statement);
    const rows = await db.runtime.unsafe(
      `explain (analyze, buffers) ${sql}`,
      params as never[],
    );
    const text = rows.map((row) => row['QUERY PLAN'] as string).join('\n');
    return { text, ms: Number(/Execution Time: ([\d.]+) ms/.exec(text)?.[1]) };
  };
  const statement = (
    role: keyof typeof callers,
    filters: CandidateFilters = {},
    q?: string,
  ) => {
    const ctx = callers[role];
    const parsed = q === undefined ? null : parseCandidateSearch(q);
    if (parsed?.kind === 'TOO_SHORT') throw new Error('query too short');
    return candidateListQuery({
      scopes: candidateListScopes(ctx),
      filters,
      search: parsed ? candidateSearchWhere(ctx, parsed) : null,
      cursor: null,
      limit: 51,
    });
  };
  const roles = Object.keys(callers) as (keyof typeof callers)[];

  beforeAll(async () => {
    await db.admin`update app.polygraph p set status = 'SCHEDULED',
      hr_user_id = a.owner_id, city = 'Київ', address = 'вул. Хрещатик, 1',
      scheduled_at = timestamptz '2026-01-01T09:00:00Z' + (n.position % 730) * interval '1 day'
      from app.application a,
        (select id, row_number() over (order by id) as position from app.polygraph) n
      where a.id = p.application_id and n.id = p.id`;
    await db.admin`analyze app.polygraph`;
  });

  it.each(roles)(
    '%s: the calendar statement stays under budget for 7 and 42 days [ADR-025 §12, UI-04]',
    async (role) => {
      const ctx = callers[role];
      const orm = drizzle(db.runtime, { schema });
      for (const range of [
        { from: '2026-11-16', to: '2026-11-22' },
        { from: '2026-11-09', to: '2026-12-20' },
        { from: '2026-06-01', to: '2026-07-12' },
      ]) {
        const query = calendarRowsQuery(
          orm,
          {
            application: applicationReadWhere(ctx),
            candidate: candidateRowReadWhere(ctx),
            summary: readsScreening(ctx),
          },
          range,
        ).toSQL();
        const rows = await db.runtime.unsafe(
          `explain (analyze, buffers) ${query.sql}`,
          query.params as never[],
        );
        const text = rows.map((r) => r['QUERY PLAN'] as string).join('\n');
        const ms = Number(/Execution Time: ([\d.]+) ms/.exec(text)?.[1]);
        if (range.to === '2026-11-22') {
          expect(text).not.toMatch(/Seq Scan on interview\b/);
          expect(text).toContain('polygraph_scheduled_idx');
        }
        expect(ms, `${role} ${range.from}`).toBeLessThan(200);
      }
    },
  );

  it.each(roles)('%s: the unfiltered list stays under budget', async (role) => {
    const { ms, text } = await run(statement(role));
    if (role !== 'Admin' && !role.includes('two verticals'))
      expect(text).not.toContain('Seq Scan on candidate');
    expect(text).toContain('probation_application_uq');
    expect(text).not.toContain('Seq Scan on probation');
    expect(ms).toBeLessThan(150);
  });

  it.each(roles)(
    '%s: every filter keeps the list under budget',
    async (role) => {
      const filters: CandidateFilters[] = [
        { stage: ['TL_INTERVIEW'] },
        { vacancyId: perfId('vacancy:5') },
        { verticalId: perfVerticalId(0) },
        { ownerId: perfUserId(0, 'RECRUITER', 0) },
        { source: ['DJINNI'] },
        { tags: ['TikTok', 'SQL'] },
        { poolOnly: true },
      ];
      for (const filter of filters) {
        const { ms } = await run(statement(role, filter));
        expect(ms, `${role} ${JSON.stringify(filter)}`).toBeLessThan(150);
      }
    },
  );

  it.each(roles)('%s: a Cyrillic name search reads IDX-16', async (role) => {
    const { ms, text } = await run(statement(role, {}, 'Тарас Ґудзь'));
    expect(text).toContain('Bitmap Index Scan on candidate_search_name_idx');
    expect(text).not.toContain('Seq Scan on candidate');
    expect(ms).toBeLessThan(150);
  });

  const runBuilder = async (query: {
    toSQL: () => { sql: string; params: unknown[] };
  }) => {
    const { sql, params } = query.toSQL();
    const rows = await db.runtime.unsafe(
      `explain (analyze, buffers) ${sql}`,
      params as never[],
    );
    const text = rows.map((row) => row['QUERY PLAN'] as string).join('\n');
    return { text, ms: Number(/Execution Time: ([\d.]+) ms/.exec(text)?.[1]) };
  };
  const paletteCandidates = async (role: keyof typeof callers, q: string) => {
    const ctx = callers[role];
    const parsed = parseCandidateSearch(q);
    if (parsed.kind === 'TOO_SHORT') throw new Error('query too short');
    const search = candidateSearchWhere(ctx, parsed);
    if (!search) throw new Error('no contacts arm');
    const orm = drizzle(db.runtime, { schema });
    return runBuilder(
      paletteCandidatesQuery(
        orm,
        {
          scope: candidateReadWhere(ctx),
          search,
          nameText: parsed.kind === 'TEXT' ? parsed.text : null,
          limit: 10,
        },
        parsed.kind === 'TEXT' ? await trigramSchemaOf(orm) : null,
      ),
    );
  };

  it.each(roles)(
    '%s: the Ctrl+K candidate block reads IDX-16 and stays under budget',
    async (role) => {
      const { ms, text } = await paletteCandidates(role, 'Тарас Ґудзь');
      expect(text).toContain('candidate_search_name_idx');
      expect(text).not.toContain('Seq Scan on candidate');
      expect(ms).toBeLessThan(150);
    },
  );

  it.each(['Admin', 'Head Recruiter', 'Recruiter', 'HR'] as const)(
    '%s: the Ctrl+K phone query reads IDX-16c',
    async (role) => {
      const { ms, text } = await paletteCandidates(role, '+38 000 0034567');
      expect(text).toContain('candidate_search_contacts_idx');
      expect(ms).toBeLessThan(150);
    },
  );

  it.each(roles)(
    '%s: the Ctrl+K vacancy block stays under budget with a bounded result',
    async (role) => {
      const orm = drizzle(db.runtime, { schema });
      for (const q of ['Медіа', 'V-0012']) {
        const query = paletteVacanciesQuery(orm, {
          scope: vacancyListWhere(callers[role]),
          q,
          limit: 10,
        });
        const { ms, text } = await runBuilder(query);
        expect(ms, `${role} ${q}`).toBeLessThan(150);
        expect(text).toContain('Limit');
      }
    },
  );

  it.each(['Admin', 'Head Recruiter', 'Recruiter', 'HR'] as const)(
    '%s: a phone search reads IDX-16c',
    async (role) => {
      const { ms, text } = await run(statement(role, {}, '+38 000 0034567'));
      expect(text).toContain(
        'Bitmap Index Scan on candidate_search_contacts_idx',
      );
      expect(ms).toBeLessThan(150);
    },
  );

  it.each(roles)(
    '%s: the filter option queries stay under budget',
    async (role) => {
      const scopes = candidateListScopes(callers[role]);
      let option = 0;
      for (const query of [
        candidateOwnersQuery(scopes),
        candidateVacanciesQuery(scopes),
      ]) {
        const result = await run(query);
        expect(
          result.ms,
          `${role} ${['owners', 'vacancies'][option++]} ${result.ms}ms\n${result.text}`,
        ).toBeLessThan(150);
      }
    },
  );
});

describe('C1-API-2 card and history at PERF-01 volume [ADR-021 gate: card < 100 ms]', () => {
  const orm = () => drizzle(db.runtime, { schema });
  const identity = {
    authUserId: randomUUID(),
    sessionId: randomUUID(),
    aal: 'aal2' as const,
  };
  const roleContext = (role: string, id: string, vertical: string | null) => ({
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity,
    auth: buildAuthContext({
      userId: id as UserId,
      roles: [{ role, verticalId: vertical }],
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db: orm(),
    clock: fixedClock(new Date(FIXED_CLOCK_ISO)),
  });
  const makeCallers = () => ({
    Admin: roleContext('ADMIN', perfUserId(0, 'ADMIN'), null),
    'Head Recruiter': roleContext(
      'HEAD_RECRUITER',
      perfUserId(0, 'HEAD_RECRUITER'),
      perfVerticalId(0),
    ),
    Recruiter: roleContext(
      'RECRUITER',
      perfUserId(0, 'RECRUITER', 0),
      perfVerticalId(0),
    ),
    HR: roleContext('HR', perfUserId(0, 'HR', 0), perfVerticalId(0)),
    'Team Lead': roleContext(
      'TEAM_LEAD',
      perfUserId(0, 'TEAM_LEAD', 0),
      perfVerticalId(0),
    ),
  });
  let callers: ReturnType<typeof makeCallers>;
  beforeAll(() => {
    callers = makeCallers();
  });
  const roles = [
    'Admin',
    'Head Recruiter',
    'Recruiter',
    'HR',
    'Team Lead',
  ] as const;
  const explain = async (query: {
    toSQL(): { sql: string; params: unknown[] };
  }) => {
    const { sql, params } = query.toSQL();
    const rows = await db.runtime.unsafe(
      `explain (analyze, buffers) ${sql}`,
      params as never[],
    );
    const text = rows.map((row) => row['QUERY PLAN'] as string).join('\n');
    return { text, ms: Number(/Execution Time: ([\d.]+) ms/.exec(text)?.[1]) };
  };
  const sample = async (role: (typeof roles)[number]) => {
    const page = await listCandidatePage(
      callers[role],
      candidateListQuerySchema.parse({}),
    );
    return page.items.slice(0, 10).map((item) => item.id);
  };

  it.each(roles)(
    '%s: the card and the first history page together stay under 100 ms',
    async (role) => {
      const ctx = callers[role];
      const ids = await sample(role);
      expect(ids.length).toBeGreaterThan(0);
      await Promise.all(ids.map((id) => getCandidateCard(ctx, id)));
      for (const id of ids) {
        const started = performance.now();
        const [card, page] = await Promise.all([
          getCandidateCard(ctx, id),
          getCandidateHistory(ctx, id, { filter: 'all' }),
        ]);
        const ms = performance.now() - started;
        expect(card.id).toBe(id);
        expect(page.items.length).toBeLessThanOrEqual(30);
        expect(ms, `${role} ${id}`).toBeLessThan(100);
      }
    },
    60_000,
  );

  it.each(roles)(
    '%s: the card statements and the event page read their indexes, never a table scan',
    async (role) => {
      const ctx = callers[role];
      const [id] = await sample(role);
      const scopes = candidateCardScopes(ctx.auth);
      const visible = await findVisibleCandidateOrThrow(ctx.auth, ctx.db, id!);
      const statements = {
        stages: await explain(
          candidateStageEventsQuery(ctx.db, id!, scopes.application),
        ),
        row: await explain(candidateCardRowQuery(ctx.db, id!, scopes)),
        applications: await explain(
          candidateCardApplicationsQuery(ctx.db, id!, scopes),
        ),
        events: await explain(
          candidateEventsQuery(ctx.db, {
            vacancyReadable: vacancyReadWhere(ctx.auth),
            declineReasonReadable: declineReasonReadWhere(ctx.auth),
            offerFileReadable: offerFileEventReadWhere(ctx.auth),
            scope: candidateEventReadWhere(
              ctx.auth,
              visible,
              commentScopes(ctx.auth).event,
            ),
            types: historyTypes('all', seesCandidatePool(ctx.auth, visible)),
            cursor: null,
            limit: 31,
          }),
        ),
      };
      expect(statements.row.text).toContain('candidate_pkey');
      expect(statements.stages.text).toContain('entity_event_application_idx');
      expect(statements.applications.text).toMatch(
        /Index (?:Only )?Scan using application_\w+_idx|Bitmap Index Scan on application_\w+_idx/,
      );
      expect(statements.events.text).toContain('entity_event_candidate_idx');
      expect(statements.applications.text).toContain(
        'probation_application_uq',
      );
      expect(statements.applications.text).not.toContain(
        'Seq Scan on probation',
      );
      for (const [name, { text, ms }] of Object.entries(statements)) {
        expect(text, name).not.toMatch(
          /Seq Scan on (?:candidate|application|entity_event|vacancy)(?!\w)/,
        );
        expect(ms, name).toBeLessThan(50);
      }
    },
  );
});
