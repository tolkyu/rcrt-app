import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql, TransactionRollbackError } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  applicationBoardSchema,
  boardColumnQuerySchema,
  boardColumnSchema,
  boardStageSchema,
  boardQuerySchema,
  type BoardQuery,
} from '../../lib/schemas/application-board';
import { DEMO_VERTICALS, demoId, seedDemo } from '../../server/db/seed/index';
import {
  seedDemoVacancies,
  demoVacancyId,
} from '../../server/db/seed/vacancies';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import {
  listApplicationBoard,
  listBoardColumn,
} from '../../server/services/application-board';
import { candidateContextFactory } from './candidate-context';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const context = candidateContextFactory(() => db.runtime);
const G = DEMO_VERTICALS.gambling;
const C = DEMO_VERTICALS.crypto;
const query = (overrides: Record<string, unknown> = {}) =>
  boardQuerySchema.parse({ verticalId: G, ...overrides });
const user = (email: string) => demoId(`user:${email}`);
const idsSchema = z.array(
  z.object({ id: z.uuid(), stage: z.enum(ACTIVE_APPLICATION_STAGES) }),
);
const rowsOf = (board: Awaited<ReturnType<typeof listApplicationBoard>>) =>
  board.columns.flatMap((column) => column.items);

beforeAll(async () => {
  db = await createTemporaryDatabase(async (admin) => {
    await admin`create schema auth`;
    await admin`create table auth.sessions (id uuid primary key, user_id uuid not null, not_after timestamptz, created_at timestamptz not null default now())`;
  });
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
}, 120000);
afterAll(async () => {
  await db?.drop();
});

describe('board role scope and VIS-02 counts', () => {
  it.each([
    ['admin@demo', 'all'],
    ['head.recruiter.gambling@demo', 'all'],
    ['recruiter1.gambling@demo', 'recruiter'],
    ['recruiter2.gambling@demo', 'recruiter'],
    ['vasyl.tl@demo', 'tl'],
    ['taras.tl@demo', 'tl'],
    ['hr@demo', 'hr'],
    ['head.hr@demo', 'hr'],
  ])(
    'returns exactly the visible cards and counts for %s',
    async (email, kind) => {
      const person = user(email);
      const expected = idsSchema.parse(
        await db.admin`
      select a.id, a.stage from app.application a join app.candidate c on c.id = a.candidate_id
      join app.vacancy v on v.id = a.vacancy_id
      where a.vertical_id = ${G} and a.deleted_at is null and c.deleted_at is null and c.merged_into_id is null
      and c.vertical_id = a.vertical_id and v.deleted_at is null and v.opened_at is not null
      and a.stage = any(${ACTIVE_APPLICATION_STAGES}::text[])
      and (${kind} = 'all' or (${kind} = 'recruiter' and (a.owner_id = ${person} or a.sourcer_id = ${person}))
        or (${kind} = 'tl' and a.team_lead_id = ${person} and a.max_stage_reached >= 3)
        or (${kind} = 'hr' and a.max_stage_reached >= 5))
      order by a.stage_entered_at desc, a.id desc`,
      );
      const result = await listApplicationBoard(context(email), query());
      expect(applicationBoardSchema.safeParse(result).success).toBe(true);
      expect(result.columns.map((column) => column.stage)).toEqual(
        ACTIVE_APPLICATION_STAGES,
      );
      expect(
        rowsOf(result)
          .map((row) => row.id)
          .sort(),
      ).toEqual(expected.map((row) => row.id).sort());
      for (const column of result.columns) {
        expect(column.count).toBe(
          expected.filter((row) => row.stage === column.stage).length,
        );
        expect(column.countCapped).toBe(false);
      }
      for (const card of rowsOf(result)) {
        expect(Object.keys(card).sort()).toEqual(
          [
            'id',
            'version',
            'stage',
            'candidate',
            'vacancy',
            'owner',
            'stageEnteredAt',
            'tlDecision',
            'isOwner',
            'actions',
            'teamLeadName',
            'screeningAt',
            'interview',
            'polygraph',
            'blocked',
          ].sort(),
        );
        expect(Object.keys(card.candidate).sort()).toEqual(
          ['id', 'fullName', 'initials'].sort(),
        );
        const movesBack =
          email === 'head.hr@demo' &&
          ['POLYGRAPH', 'OFFER'].includes(card.stage);
        if ((kind === 'hr' && !movesBack) || card.stage === 'PROBATION')
          expect(card.actions).toEqual([]);
        if (movesBack)
          expect(card.actions.map((entry) => entry.action)).toEqual([
            'MOVE_BACK',
          ]);
        if (kind === 'recruiter' || kind === 'tl')
          if (['TL_INTERVIEW', 'POLYGRAPH', 'OFFER'].includes(card.stage))
            expect(card.actions.map((entry) => entry.action)).not.toContain(
              'MOVE_BACK',
            );
        if (kind === 'tl' || kind === 'hr')
          expect(card.teamLeadName).toBeNull();
        if (card.stage !== 'POLYGRAPH') expect(card.polygraph).toBeNull();
        if (card.stage !== 'IN_WORK') expect(card.screeningAt).toBeNull();
      }
    },
  );
  it('denies Finance, foreign verticals and withheld Admin grants', async () => {
    await expect(
      listApplicationBoard(context('finance@demo'), query()),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    await expect(
      listApplicationBoard(
        context('recruiter1.gambling@demo'),
        query({ verticalId: C }),
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    await expect(
      listApplicationBoard(context('admin@demo', { aal: 'aal1' }), query()),
    ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
  });
  it('filters one vacancy and mine by ownership', async () => {
    const result = await listApplicationBoard(
      context('head.recruiter.gambling@demo'),
      query({ vacancyId: demoVacancyId('vasyl-facebook-senior') }),
    );
    expect(
      rowsOf(result).every(
        (card) => card.vacancy.id === demoVacancyId('vasyl-facebook-senior'),
      ),
    ).toBe(true);
    const mine = await listApplicationBoard(
      context('recruiter1.gambling@demo'),
      query({ mine: 'true' }),
    );
    const own = idsSchema.parse(
      await db.admin`select id, stage from app.application where deleted_at is null and vertical_id = ${G} and stage = any(${ACTIVE_APPLICATION_STAGES}::text[]) and (owner_id = ${user('recruiter1.gambling@demo')} or sourcer_id = ${user('recruiter1.gambling@demo')})`,
    );
    expect(
      rowsOf(mine)
        .map((card) => card.id)
        .sort(),
    ).toEqual(own.map((row) => row.id).sort());
    const foreign = await listApplicationBoard(
      context('admin@demo'),
      query({ vacancyId: demoVacancyId('crypto-trader-open') }),
    );
    expect(
      foreign.columns.every(
        (column) => column.count === 0 && column.items.length === 0,
      ),
    ).toBe(true);
  });
  it('keeps a sourced card of another owner under mine and drops unrelated cards', async () => {
    const head = user('head.recruiter.gambling@demo');
    const rows = idsSchema.parse(
      await db.admin`select id, stage from app.application where deleted_at is null and vertical_id = ${G} and stage = 'NEW' and owner_id <> ${head} and sourcer_id <> ${head} order by id limit 2`,
    );
    const [sourced, unrelated] = rows;
    if (!sourced || !unrelated) throw new Error('Expected two foreign cards');
    const [before] =
      await db.admin`select sourcer_id from app.application where id = ${sourced.id}`;
    await db.admin`update app.application set sourcer_id = ${head} where id = ${sourced.id}`;
    try {
      const ids = rowsOf(
        await listApplicationBoard(
          context('head.recruiter.gambling@demo'),
          query({ mine: 'true' }),
        ),
      ).map((card) => card.id);
      expect(ids).toContain(sourced.id);
      expect(ids).not.toContain(unrelated.id);
    } finally {
      await db.admin`update app.application set sourcer_id = ${String(before?.sourcer_id)} where id = ${sourced.id}`;
    }
  });
  it('runs one database statement for all columns including per-row actions', async () => {
    const captured: string[] = [];
    const ctx = context('recruiter1.gambling@demo');
    await listApplicationBoard(
      {
        ...ctx,
        db: drizzle(db.runtime, {
          schema,
          logger: {
            logQuery: (text) => {
              captured.push(text);
            },
          },
        }),
      },
      query(),
    );
    expect(captured).toHaveLength(1);
    expect(captured[0]).toContain('unnest(');
    expect(captured[0]).toContain(
      "'NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION'",
    );
    expect(captured[0]).toContain('union all');
  });
  it('combines mixed role scopes without duplicating cards', async () => {
    const mixed = context('recruiter1.gambling@demo', {
      roles: [
        { role: 'RECRUITER', verticalId: G },
        { role: 'HR', verticalId: G },
      ],
    });
    const board = await listApplicationBoard(mixed, query());
    const cards = rowsOf(board);
    expect(new Set(cards.map((card) => card.id)).size).toBe(cards.length);
    const rec = rowsOf(
      await listApplicationBoard(context('recruiter1.gambling@demo'), query()),
    );
    expect(
      rec.every((card) => cards.some((mixedCard) => mixedCard.id === card.id)),
    ).toBe(true);
    const hr = rowsOf(
      await listApplicationBoard(
        context('recruiter1.gambling@demo', {
          roles: [{ role: 'HR', verticalId: G }],
        }),
        query(),
      ),
    );
    expect(cards.map((card) => card.id).sort()).toEqual(
      [...new Set([...rec, ...hr].map((card) => card.id))].sort(),
    );
  });
  it('excludes deleted and merged candidates and deleted/draft vacancies from counts and cards', async () => {
    const ctx = context('admin@demo');
    for (const patch of [
      'candidate',
      'application',
      'merged',
      'vacancy',
      'draft',
    ]) {
      await drizzle(db.admin, { schema })
        .transaction(async (tx) => {
          const before = rowsOf(
            await listApplicationBoard({ ...ctx, db: tx }, query()),
          );
          const card = before[0];
          if (!card) throw new Error('Missing board fixture');
          const mergeTarget = before.at(-1);
          if (!mergeTarget) throw new Error('Missing merge target');
          if (patch === 'candidate')
            await tx.execute(
              sql`update app.candidate set deleted_at = now(), deleted_by = ${user('admin@demo')}, delete_reason = 'Board test' where id = ${card.candidate.id}`,
            );
          if (patch === 'application')
            await tx.execute(
              sql`update app.application set deleted_at = now(), deleted_by = ${user('admin@demo')}, delete_reason = 'Board test' where id = ${card.id}`,
            );
          if (patch === 'merged')
            await tx.execute(
              sql`update app.candidate set merged_into_id = ${mergeTarget.candidate.id} where id = ${card.candidate.id}`,
            );
          if (patch === 'vacancy')
            await tx.execute(
              sql`update app.vacancy set deleted_at = now(), deleted_by = ${user('admin@demo')}, delete_reason = 'Board test' where id = ${card.vacancy.id}`,
            );
          if (patch === 'draft') {
            const draftId = randomUUID();
            await tx.execute(
              sql`insert into app.vacancy (id, vertical_id, position_id, title, created_by, status, team_lead_id)
                select ${draftId}, vertical_id, position_id, 'Board draft', created_by, 'DRAFT', team_lead_id from app.vacancy where id = ${card.vacancy.id}`,
            );
            await tx.execute(
              sql`update app.application set vacancy_id = ${draftId} where id = ${card.id}`,
            );
          }
          const result = await listApplicationBoard(
            { ...ctx, db: tx },
            query(),
          );
          expect(rowsOf(result).some((item) => item.id === card.id)).toBe(
            false,
          );
          expect(
            result.columns.reduce((sum, column) => sum + column.count, 0),
          ).toBe(rowsOf(result).length);
          tx.rollback();
        })
        .catch((error: unknown) => {
          if (!(error instanceof TransactionRollbackError)) throw error;
        });
    }
  });
  it('the database forbids an active candidate crossing verticals', async () => {
    const card = rowsOf(
      await listApplicationBoard(context('admin@demo'), query()),
    )[0];
    if (!card) throw new Error('Missing active candidate fixture');
    await expect(
      drizzle(db.admin, { schema }).transaction(async (tx) => {
        await tx.execute(
          sql`update app.candidate set vertical_id = ${C} where id = ${card.candidate.id}`,
        );
      }),
    ).rejects.toMatchObject({
      cause: { message: 'CANDIDATE_HAS_ACTIVE_APPLICATIONS', code: 'P0001' },
    });
  });
});

describe('board paging and bound cursors', () => {
  let vacancyId: string;
  let filters: BoardQuery;
  beforeAll(async () => {
    vacancyId = randomUUID();
    await db.admin`insert into app.vacancy (id, vertical_id, position_id, title, created_by, status, opened_at)
      select ${vacancyId}, vertical_id, position_id, 'Board paging', created_by, 'OPEN', now() from app.vacancy where id = ${demoVacancyId('vasyl-facebook-senior')}`;
    await db.admin`with people as (insert into app.candidate (vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at)
      select ${G}, 'Board paging ' || n, 'board paging ' || n, ${user('recruiter1.gambling@demo')}, ${user('recruiter1.gambling@demo')}, now(), now() from generate_series(1, 1005) n returning id)
      insert into app.application (candidate_id, vacancy_id, vertical_id, position_id, owner_id, sourcer_id, source_type, stage, max_stage_reached, stage_entered_at, last_activity_at)
      select people.id, v.id, v.vertical_id, v.position_id, ${user('recruiter1.gambling@demo')}, ${user('recruiter1.gambling@demo')}, 'DIRECT', 'NEW', 1, '2026-12-21T12:00:00.123456Z', now()
      from people cross join app.vacancy v where v.id = ${vacancyId}`;
    filters = query({ vacancyId });
  });
  it('caps scoped counts at 1000, preserves full timestamp ties and walks every row once', async () => {
    const expected = idsSchema.parse(
      await db.admin`select id, stage from app.application where vacancy_id = ${vacancyId} order by stage_entered_at desc, id desc`,
    );
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listBoardColumn(
        context('recruiter1.gambling@demo'),
        'NEW',
        { ...filters, cursor },
      );
      expect(page.count).toBe(1000);
      expect(page.countCapped).toBe(true);
      seen.push(...page.items.map((card) => card.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(expected.map((row) => row.id));
    expect(new Set(seen).size).toBe(1005);
  });
  it('rejects altered cursor, actor, stage, vertical, vacancy, mine and grant context', async () => {
    const ctx = context('recruiter1.gambling@demo');
    const first = await listBoardColumn(ctx, 'NEW', filters);
    const cursor = first.nextCursor;
    if (!cursor) throw new Error('Missing cursor fixture');
    const altered = (cursor[0] === 'A' ? 'B' : 'A') + cursor.slice(1);
    const attempts = [
      () => listBoardColumn(ctx, 'NEW', { ...filters, cursor: altered }),
      () => listBoardColumn(ctx, 'IN_WORK', { ...filters, cursor }),
      () => listBoardColumn(ctx, 'NEW', { ...filters, mine: true, cursor }),
      () =>
        listBoardColumn(ctx, 'NEW', {
          ...filters,
          vacancyId: randomUUID(),
          cursor,
        }),
      () =>
        listBoardColumn(context('recruiter2.gambling@demo'), 'NEW', {
          ...filters,
          cursor,
        }),
      () =>
        listBoardColumn(
          context('recruiter1.gambling@demo', {
            roles: [{ role: 'HEAD_RECRUITER', verticalId: G }],
          }),
          'NEW',
          { ...filters, cursor },
        ),
      () =>
        listBoardColumn(context('admin@demo'), 'NEW', {
          ...filters,
          verticalId: C,
          cursor,
        }),
    ];
    for (const attempt of attempts)
      await expect(attempt()).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
        status: 400,
      });
  });
  it('HTTP: an Admin-issued cursor works for Admin and is refused for HR with 400', async () => {
    async function route(email: string, aal: 'aal1' | 'aal2') {
      const ctx = context(email, { aal });
      const authUserId = randomUUID();
      const sessionId = randomUUID();
      const at = ctx.clock.now();
      await db.admin`update app.app_user set auth_user_id = ${authUserId} where id = ${ctx.auth.userId}`;
      await db.admin`insert into auth.sessions (id, user_id, created_at) values (${sessionId}, ${authUserId}, ${at.toISOString()}::timestamptz)`;
      await db.admin`insert into app.user_session (session_id, user_id, method, started_at, last_seen_at, mfa_verified_at) values (${sessionId}, ${ctx.auth.userId}, 'MAGIC_LINK', ${at.toISOString()}::timestamptz, ${at.toISOString()}::timestamptz, ${aal === 'aal2' ? at.toISOString() : null}::timestamptz)`;
      const defineRoute = createRouteFactory({
        db: () => ctx.db,
        clock: ctx.clock,
        appUrl: () => 'http://localhost:3100',
        registry: createApiRegistry(),
        verifyIdentity: async () => ({ authUserId, sessionId, aal }),
      });
      return defineRoute(
        {
          method: 'GET',
          path: '/applications/board/{stage}',
          operationId: 'listBoardColumn',
          permission: 'application.read',
          tags: ['Applications'],
          summary: 'Board column HTTP fixture',
          params: z.strictObject({ stage: boardStageSchema }),
          query: boardColumnQuerySchema,
          response: boardColumnSchema,
          errors: [404],
        },
        (requestContext, { params, query: input }) =>
          listBoardColumn(requestContext, params.stage, input),
      );
    }
    const admin = await route('admin@demo', 'aal2');
    const hr = await route('hr@demo', 'aal1');
    const url = `http://localhost:3100/api/v1/applications/board/NEW?verticalId=${filters.verticalId}&vacancyId=${vacancyId}`;
    const routeContext = { params: Promise.resolve({ stage: 'NEW' }) };
    const first = await admin(new Request(url), routeContext);
    expect(first.status).toBe(200);
    const { nextCursor } = boardColumnSchema.parse(await first.json());
    if (!nextCursor) throw new Error('Expected an Admin-issued board cursor');
    const nextUrl = `${url}&cursor=${encodeURIComponent(nextCursor)}`;
    const sameActor = await admin(new Request(nextUrl), routeContext);
    expect(sameActor.status).toBe(200);
    const otherActor = await hr(new Request(nextUrl), routeContext);
    expect(otherActor.status).toBe(400);
    expect(await otherActor.json()).toMatchObject({
      code: 'VALIDATION_FAILED',
      errors: [{ path: 'query.cursor', code: 'custom' }],
    });
  });
  it('strictly validates query inputs and rejects cursor garbage', () => {
    expect(boardQuerySchema.safeParse({}).success).toBe(false);
    expect(
      boardQuerySchema.safeParse({ verticalId: G, positionId: randomUUID() })
        .success,
    ).toBe(false);
    expect(
      boardColumnQuerySchema.safeParse({ verticalId: G, cursor: 'bad+cursor' })
        .success,
    ).toBe(false);
    expect(
      boardQuerySchema.safeParse({ verticalId: G, mine: 'yes' }).success,
    ).toBe(false);
  });
});

describe('board card facts per role', () => {
  const SCHEDULED = '2026-11-16T09:00:00.000Z';
  const recruiter = 'recruiter1.gambling@demo';
  const head = 'head.recruiter.gambling@demo';
  let vacancyId: string;
  let inWork: string;
  let fresh: string;

  const add = async (stage: 'NEW' | 'IN_WORK') => {
    const id = randomUUID();
    const owner = user(recruiter);
    await db.admin`with person as (insert into app.candidate (vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at)
      values (${G}, ${`Фактова Картка ${stage}`}, ${`фактова картка ${stage.toLowerCase()}`}, ${owner}, ${owner}, now(), now()) returning id)
      insert into app.application (id, candidate_id, vacancy_id, vertical_id, position_id, owner_id, sourcer_id, source_type, stage, max_stage_reached, stage_entered_at, last_activity_at)
      select ${id}, person.id, v.id, v.vertical_id, v.position_id, ${owner}, ${owner}, 'DIRECT', ${stage}, app.stage_rank(${stage}), now(), now()
      from person cross join app.vacancy v where v.id = ${vacancyId}`;
    return id;
  };
  const cardsFor = async (email: string) =>
    new Map(
      rowsOf(
        await listApplicationBoard(context(email), query({ vacancyId })),
      ).map((card) => [card.id, card]),
    );
  const setVacancy = (status: 'OPEN' | 'ON_HOLD', teamLeadId: string | null) =>
    db.admin`update app.vacancy set status = ${status}, team_lead_id = ${teamLeadId} where id = ${vacancyId}`;

  beforeAll(async () => {
    vacancyId = randomUUID();
    await db.admin`insert into app.vacancy (id, vertical_id, position_id, title, created_by, team_lead_id, status, opened_at)
      select ${vacancyId}, vertical_id, position_id, 'Факти картки', created_by, ${user('vasyl.tl@demo')}, 'OPEN', now() from app.vacancy where id = ${demoVacancyId('vasyl-facebook-senior')}`;
    fresh = await add('NEW');
    inWork = await add('IN_WORK');
    await db.admin`insert into app.interview (application_id, kind, status, scheduled_at)
      values (${inWork}, 'SCREENING', 'SCHEDULED', ${SCHEDULED})`;
  });

  it.each([recruiter, head, 'admin@demo'])(
    'gives %s the Team Lead name and the screening time',
    async (email) => {
      const cards = await cardsFor(email);
      expect(cards.get(inWork)).toMatchObject({
        teamLeadName: expect.any(String),
        screeningAt: SCHEDULED,
      });
      expect(cards.get(fresh)).toMatchObject({
        teamLeadName: null,
        screeningAt: null,
        blocked: [],
      });
    },
  );

  it('pins the screening time and Team Lead name of a moved-back card for Team Lead and HR', async () => {
    await db.admin`update app.application set max_stage_reached = 5, team_lead_id = ${user('vasyl.tl@demo')} where id = ${inWork}`;
    try {
      const lead = (await cardsFor('vasyl.tl@demo')).get(inWork);
      expect(lead).toMatchObject({
        screeningAt: SCHEDULED,
        teamLeadName: null,
        blocked: [],
      });
      const hr = (await cardsFor('hr@demo')).get(inWork);
      expect(hr).toMatchObject({
        screeningAt: null,
        teamLeadName: null,
        blocked: [],
      });
    } finally {
      await db.admin`update app.application set max_stage_reached = 2, team_lead_id = null where id = ${inWork}`;
    }
  });

  it('gives no other-owner reason on the board to a sourcer who cannot move the card', async () => {
    await db.admin`update app.application set sourcer_id = ${user('recruiter2.gambling@demo')} where id = ${fresh}`;
    try {
      const card = (await cardsFor('recruiter2.gambling@demo')).get(fresh);
      expect(card).toMatchObject({ actions: [], blocked: [] });
    } finally {
      await db.admin`update app.application set sourcer_id = ${user(recruiter)} where id = ${fresh}`;
    }
  });

  it('explains an on-hold vacancy with the same reason the card uses', async () => {
    await setVacancy('ON_HOLD', user('vasyl.tl@demo'));
    try {
      const card = (await cardsFor(recruiter)).get(fresh);
      expect(card?.actions.map((item) => item.action)).not.toContain(
        'START_SCREENING',
      );
      expect(card?.blocked).toEqual([
        { action: 'START_SCREENING', reason: 'VACANCY_ON_HOLD' },
      ]);
    } finally {
      await setVacancy('OPEN', user('vasyl.tl@demo'));
    }
  });

  it('explains a vacancy without a Team Lead on the submit move', async () => {
    await setVacancy('OPEN', null);
    try {
      const card = (await cardsFor(recruiter)).get(inWork);
      expect(card?.teamLeadName).toBeNull();
      expect(card?.blocked).toEqual([
        { action: 'SUBMIT_TO_TL', reason: 'NO_TEAM_LEAD' },
      ]);
    } finally {
      await setVacancy('OPEN', user('vasyl.tl@demo'));
    }
  });
});

it('returns only the latest neutral polygraph summary in the application scope [POLY-05, D258]', async () => {
  const [{ id }] = z.tuple([z.object({ id: z.uuid() })]).parse(
    await db.admin`select a.id from app.application a
      join app.candidate c on c.id = a.candidate_id and c.vertical_id = a.vertical_id
      join app.vacancy v on v.id = a.vacancy_id
      where a.vertical_id = ${G} and a.stage = 'POLYGRAPH'
        and a.max_stage_reached >= app.stage_rank('POLYGRAPH')
        and a.deleted_at is null and c.deleted_at is null and c.merged_into_id is null
        and v.deleted_at is null and v.opened_at is not null
        and not exists (select 1 from app.polygraph p where p.application_id = a.id)
      order by a.stage_entered_at desc, a.id desc limit 1`,
  );
  const time = '2026-12-01T12:00:00.000Z';
  await db.admin`insert into app.polygraph
    (application_id, attempt_no, status, scheduled_at, hr_user_id, city, address, review_comment)
    values
    (${id}, 1, 'CANCELLED', '2026-11-01', null, null, null, null),
    (${id}, 2, 'RESULT_RETURNED', ${time}, ${user('hr@demo')}, 'Київ', 'Закрита адреса', 'Закрита примітка')`;

  const recruiter = { role: 'HEAD_RECRUITER', verticalId: G };
  for (const [roles, state] of [
    [[recruiter, { role: 'HR', verticalId: C }], 'AWAITING_RESULT'],
    [[recruiter, { role: 'HR', verticalId: G }], 'RETURNED'],
    [[{ role: 'ADMIN', verticalId: null }], 'RETURNED'],
  ] as const) {
    const result = await listBoardColumn(
      context('admin@demo', { roles }),
      'POLYGRAPH',
      query(),
    );
    expect(
      boardColumnSchema.parse(result).items.find((card) => card.id === id)
        ?.polygraph,
    ).toEqual({ state, scheduledAt: time });
  }
});
