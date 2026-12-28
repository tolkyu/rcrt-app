import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cloneSuggestionPageSchema,
  cloneSuggestionQuerySchema,
  type CloneSuggestionPage,
} from '../../lib/schemas/clone-suggestion';
import {
  vacancyDetailSchema,
  vacancyIdParamsSchema,
} from '../../lib/schemas/vacancy';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import {
  buildOpenApiDocument,
  createApiRegistry,
} from '../../server/http/openapi';
import '../../app/api/v1/vacancies/[vacancyId]/clone-suggestions/route';
import { listCloneSuggestions } from '../../server/services/clone-suggestion';
import { getVacancyDetail } from '../../server/services/vacancy';
import {
  addApplication,
  addCandidate,
  addPosition,
  addUser,
  addVacancy,
  createRoute,
  problem,
  world,
  type Args,
  type Identity,
} from '../support/application-world';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;

beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close()]);
});

function suggestionRoute(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const get = defineRoute(
    {
      method: 'GET',
      path: '/vacancies/{vacancyId}/clone-suggestions',
      operationId: 'listCloneSuggestions',
      permission: 'vacancy.read',
      summary: 'Suggestions',
      tags: ['Vacancies'],
      params: vacancyIdParamsSchema,
      query: cloneSuggestionQuerySchema,
      response: cloneSuggestionPageSchema,
      errors: [403, 404, 409],
    },
    (ctx, { params, query }) =>
      listCloneSuggestions(ctx, params.vacancyId, query),
  );
  return (vacancyId: string, search = '') =>
    get(
      new Request(
        `${TEST_APP_URL}/api/v1/vacancies/${vacancyId}/clone-suggestions${search}`,
      ),
      { params: Promise.resolve({ vacancyId }) },
    );
}

function detailResponse(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const get = defineRoute(
    {
      method: 'GET',
      path: '/vacancies/{vacancyId}',
      operationId: 'getVacancy',
      permission: 'vacancy.read',
      summary: 'Detail',
      tags: ['Vacancies'],
      params: vacancyIdParamsSchema,
      response: vacancyDetailSchema,
      errors: [404],
    },
    (ctx, { params }) => getVacancyDetail(ctx, params.vacancyId),
  );
  return (vacancyId: string) =>
    get(new Request(`${TEST_APP_URL}/api/v1/vacancies/${vacancyId}`), {
      params: Promise.resolve({ vacancyId }),
    });
}

function detailRoute(args: Args, identity: Identity) {
  return async (vacancyId: string) => {
    const response = await detailResponse(args, identity)(vacancyId);
    expect(response.status).toBe(200);
    return vacancyDetailSchema.parse(await response.json());
  };
}

async function pageOf(response: Response): Promise<CloneSuggestionPage> {
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return cloneSuggestionPageSchema.parse(await response.json());
}

const names = (page: CloneSuggestionPage) =>
  page.items.map((item) => item.fullName);

async function cloneWorld(args: Args) {
  const base = await world(args);
  const { verticalId, head, positionId } = base;
  const sourceId = await addVacancy(args, {
    verticalId,
    positionId,
    createdBy: head.id,
    status: 'FILLED',
  });
  const cloneId = await addVacancy(args, {
    verticalId,
    positionId,
    createdBy: head.id,
    clonedFromVacancyId: sourceId,
  });
  await args.ctx.db.insert(schema.vacancyRecruiter).values({
    vacancyId: cloneId,
    userId: args.user.id,
    assignedBy: head.id,
  });
  const person = async (
    fullName: string,
    options: {
      reason?: string;
      closedAt?: Date;
      sourcerId?: string;
      candidate?: Partial<typeof schema.candidate.$inferInsert>;
      stage?: 'REJECTED' | 'WITHDRAWN';
    } = {},
  ) => {
    const sourcerId = options.sourcerId ?? args.user.id;
    const id = await addCandidate(args, {
      verticalId,
      sourcerId,
      fullName,
      searchName: fullName.toLowerCase(),
      ...options.candidate,
    });
    const stage = options.stage ?? 'REJECTED';
    const application = await addApplication(args, {
      candidateId: id,
      vacancyId: sourceId,
      verticalId,
      positionId,
      ownerId: sourcerId,
      sourcerId,
      stage,
      closedAt: options.closedAt ?? new Date('2026-11-10T09:00:00Z'),
      ...(stage === 'REJECTED'
        ? { closedReasonCode: options.reason ?? 'TL_INTERVIEW_FAILED' }
        : {}),
    });
    return { id, applicationId: application.id };
  };
  const elsewhere = () => addPosition(args, verticalId, head.id);
  const other = async (
    candidateId: string,
    values: Partial<typeof schema.application.$inferInsert> = {},
  ) => {
    const otherPosition = await elsewhere();
    const vacancyId = await addVacancy(args, {
      verticalId,
      positionId: otherPosition,
      createdBy: head.id,
    });
    return addApplication(args, {
      candidateId,
      vacancyId,
      verticalId,
      positionId: otherPosition,
      ownerId: args.user.id,
      sourcerId: args.user.id,
      ...values,
    });
  };
  return { ...base, sourceId, cloneId, person, other };
}

describe('GET /api/v1/vacancies/{id}/clone-suggestions [STORY-VAC-05-1, STORY-VAC-05-2, VAC-05, D192]', () => {
  it('is registered in the published OpenAPI document', () => {
    const published: unknown = JSON.parse(
      readFileSync('openapi/openapi.json', 'utf8'),
    );
    expect(buildOpenApiDocument().paths).toHaveProperty(
      '/vacancies/{vacancyId}/clone-suggestions',
    );
    expect(published).toMatchObject(buildOpenApiDocument());
  });

  it('lists only suitable people of the VAC-05-2 table and brings them back when the fact ends', async () => {
    await fixture.run(async (args) => {
      const w = await cloneWorld(args);
      const { db, clock } = args.ctx;
      await w.person('А Придатний');
      const b = await w.person('Б Видалений', { reason: 'SALARY_MISMATCH' });
      await db
        .update(schema.candidate)
        .set({
          deletedAt: clock.now(),
          deletedBy: w.head.id,
          deleteReason: 'тест',
        })
        .where(eq(schema.candidate.id, b.id));
      const c = await w.person('В Зайнятий', { reason: 'TL_DECLINED_PROFILE' });
      const active = await w.other(c.id);
      const d = await w.person('Г Переведений', {
        reason: 'OFFER_DECLINED_BY_CANDIDATE',
      });
      const foreign = randomUUID();
      await db
        .insert(schema.vertical)
        .values({ id: foreign, name: `Інша ${foreign}` });
      await db
        .update(schema.candidate)
        .set({ verticalId: foreign })
        .where(eq(schema.candidate.id, d.id));
      await w.person('Д Поліграф', { reason: 'POLYGRAPH_FAILED' });
      const f = await w.person('Е Випробуваний', {
        reason: 'TL_DECLINED_PROFILE',
      });
      await w.other(f.id, {
        stage: 'PROBATION_PASSED',
        maxStageReached: 8,
        closedAt: clock.now(),
      });
      await w.person('Є Колишній', {
        reason: 'TL_DECLINED_PROFILE',
        candidate: { formerEmployee: true },
      });
      await w.person('Ж Самовідвід', { stage: 'WITHDRAWN' });
      await w.person('З Дублікат', { reason: 'DUPLICATE' });
      const failedProbation = await w.person('И Випробування');
      await w.other(failedProbation.id, {
        stage: 'PROBATION_FAILED',
        maxStageReached: 7,
        closedAt: clock.now(),
      });
      const failedPolygraph = await w.person('І Поліграф раніше');
      const tested = await w.other(failedPolygraph.id, {
        stage: 'REJECTED',
        maxStageReached: 5,
        closedReasonCode: 'OTHER',
      });
      await db.insert(schema.polygraph).values({
        applicationId: tested.id,
        attemptNo: 1,
        status: 'FAILED',
        hrUserId: w.head.id,
        scheduledAt: clock.now(),
      });
      const merged = await w.person('Й Злитий');
      const survivor = await w.person('К Головний');
      await db
        .update(schema.candidate)
        .set({ mergedIntoId: survivor.id })
        .where(eq(schema.candidate.id, merged.id));
      const taken = await w.person('Л Уже в клоні');
      await addApplication(args, {
        candidateId: taken.id,
        vacancyId: w.cloneId,
        verticalId: w.verticalId,
        positionId: w.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        stage: 'REJECTED',
      });

      const list = suggestionRoute(args, w.head.identity);
      const first = await pageOf(await list(w.cloneId));
      expect(names(first)).toEqual(['А Придатний', 'Є Колишній', 'К Головний']);
      expect(first.nextCursor).toBeNull();
      expect(first.items[1]).toMatchObject({
        formerEmployee: true,
        reason: 'Профіль не підійшов тімліду',
        rejectedOn: '2026-11-10',
      });

      await db
        .update(schema.candidate)
        .set({ deletedAt: null, deletedBy: null, deleteReason: null })
        .where(eq(schema.candidate.id, b.id));
      await db
        .update(schema.application)
        .set({
          stage: 'WITHDRAWN',
          closedAt: clock.now(),
          closedReasonCode: null,
        })
        .where(eq(schema.application.id, active.id));
      expect(names(await pageOf(await list(w.cloneId)))).toEqual([
        'А Придатний',
        'Б Видалений',
        'В Зайнятий',
        'Є Колишній',
        'К Головний',
      ]);
    });
  });

  it('pages 20 at a time by the Kyiv rejection date and the name, and keeps the place when the cursor row leaves', async () => {
    await fixture.run(async (args) => {
      const w = await cloneWorld(args);
      const late = await w.person('Ярема Пізній', {
        closedAt: new Date('2026-12-20T22:30:00Z'),
      });
      const expected = ['Ярема Пізній'];
      const inserted: { id: string }[] = [late];
      for (let n = 0; n < 24; n++) {
        const name = `Кандидат ${String(n).padStart(2, '0')}`;
        expected.push(name);
        inserted.push(
          await w.person(name, {
            closedAt: new Date(`2026-11-10T${n % 2 ? '08' : '12'}:00:00Z`),
          }),
        );
      }
      const list = suggestionRoute(args, w.head.identity);
      const first = await pageOf(await list(w.cloneId));
      expect(first.items[0]!.rejectedOn).toBe('2026-12-21');
      expect(names(first)).toEqual(expected.slice(0, 20));
      const cursor = `?cursor=${first.nextCursor}`;
      expect(cursor).not.toContain('Кандидат');
      await addApplication(args, {
        candidateId: first.items[19]!.id,
        vacancyId: w.cloneId,
        verticalId: w.verticalId,
        positionId: w.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
      });
      const second = await pageOf(await list(w.cloneId, cursor));
      expect(names(second)).toEqual(expected.slice(20));
      expect(second.nextCursor).toBeNull();
      const forged = await list(w.cloneId, '?cursor=abc');
      expect(forged.status).toBe(400);
      expect((await problem(forged)).code).toBe('VALIDATION_FAILED');
      expect((await list(w.cloneId, '?q=x')).status).toBe(400);
      expect(inserted).toHaveLength(25);
    });
  });

  it('shows one row per person with the latest qualifying rejection', async () => {
    await fixture.run(async (args) => {
      const w = await cloneWorld(args);
      const twice = await w.person('Двічі Відхилений', {
        reason: 'SALARY_MISMATCH',
        closedAt: new Date('2026-10-01T09:00:00Z'),
      });
      await addApplication(args, {
        candidateId: twice.id,
        vacancyId: w.sourceId,
        verticalId: w.verticalId,
        positionId: w.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        stage: 'REJECTED',
        closedAt: new Date('2026-11-01T09:00:00Z'),
        closedReasonCode: 'TL_DECLINED_PROFILE',
      });
      const page = await pageOf(
        await suggestionRoute(args, w.head.identity)(w.cloneId),
      );
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({
        rejectedOn: '2026-11-01',
        reason: 'Профіль не підійшов тімліду',
      });
    });
  });

  it('applies the access table of §2.1 to the list, the block and the add [§2.3]', async () => {
    await fixture.run(async (args) => {
      const w = await cloneWorld(args);
      const mine = await w.person('Мій Кандидат');
      const theirs = await w.person('Чужий Кандидат', { sourcerId: w.head.id });
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const weakAdmin = await addUser(args, 'ADMIN', null, { aal: 'aal1' });
      const lead = await addUser(args, 'TEAM_LEAD', w.verticalId);
      const hr = await addUser(args, 'HR', w.verticalId);
      const headHr = await addUser(args, 'HEAD_HR', w.verticalId);
      const finance = await addUser(args, 'FINANCE', null);
      const foreign = randomUUID();
      await args.ctx.db
        .insert(schema.vertical)
        .values({ id: foreign, name: `Інша ${foreign}` });
      const foreignHead = await addUser(args, 'HEAD_RECRUITER', foreign);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ teamLeadId: lead.id })
        .where(eq(schema.vacancy.id, w.cloneId));

      expect(
        names(
          await pageOf(await suggestionRoute(args, args.identity)(w.cloneId)),
        ),
      ).toEqual(['Мій Кандидат']);
      for (const user of [admin, w.head])
        expect(
          names(
            await pageOf(await suggestionRoute(args, user.identity)(w.cloneId)),
          ),
        ).toEqual(['Мій Кандидат', 'Чужий Кандидат']);

      for (const [identity, status] of [
        [lead.identity, 403],
        [hr.identity, 403],
        [headHr.identity, 403],
        [finance.identity, 404],
        [foreignHead.identity, 404],
      ] as const) {
        const response = await suggestionRoute(args, identity)(w.cloneId);
        expect(response.status).toBe(status);
        await problem(response);
        const added = await createRoute(
          args,
          identity,
        )({
          candidateId: mine.id,
          vacancyId: w.cloneId,
        });
        expect(added.status).toBe(status);
      }

      const refused = await createRoute(
        args,
        weakAdmin.identity,
      )({
        candidateId: mine.id,
        vacancyId: w.cloneId,
      });
      expect((await problem(refused)).code).toBe('MFA_REQUIRED');
      const hidden = await createRoute(
        args,
        args.identity,
      )({
        candidateId: theirs.id,
        vacancyId: w.cloneId,
      });
      expect(hidden.status).toBe(404);
      const added = await createRoute(
        args,
        args.identity,
      )({
        candidateId: mine.id,
        vacancyId: w.cloneId,
      });
      expect(added.status).toBe(201);
      expect(
        names(
          await pageOf(await suggestionRoute(args, args.identity)(w.cloneId)),
        ),
      ).toEqual([]);
    });
  });

  it('follows the clone status, a vacancy that is not a clone and the source read scope [§2.3]', async () => {
    await fixture.run(async (args) => {
      const w = await cloneWorld(args);
      await w.person('Мій Кандидат');
      const list = suggestionRoute(args, w.head.identity);
      const candidateId = (await pageOf(await list(w.cloneId))).items[0]!.id;
      const draftId = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: w.positionId,
        createdBy: w.head.id,
        clonedFromVacancyId: w.sourceId,
        status: 'DRAFT',
      });
      await args.ctx.db
        .update(schema.vacancy)
        .set({ status: 'ON_HOLD' })
        .where(eq(schema.vacancy.id, w.cloneId));
      for (const id of [draftId, w.cloneId]) {
        expect((await pageOf(await list(id))).items).toHaveLength(1);
        expect(
          (await detailRoute(args, w.head.identity)(id)).cloneSource,
        ).toBeDefined();
        const refused = await createRoute(
          args,
          w.head.identity,
        )({
          candidateId,
          vacancyId: id,
        });
        expect((await problem(refused)).code).toBe('VACANCY_NOT_OPEN');
      }
      for (const status of ['ON_HOLD', 'OPEN'] as const) {
        await args.ctx.db
          .update(schema.vacancy)
          .set({ status })
          .where(eq(schema.vacancy.id, w.cloneId));
        expect((await pageOf(await list(w.cloneId))).items).toHaveLength(1);
      }
      await args.ctx.db
        .update(schema.vacancy)
        .set({ status: 'FILLED', closedAt: args.ctx.clock.now() })
        .where(eq(schema.vacancy.id, w.cloneId));
      const closed = await list(w.cloneId);
      expect(closed.status).toBe(409);
      expect((await problem(closed)).code).toBe('VACANCY_NOT_OPEN');
      expect((await pageOf(await list(w.vacancyId))).items).toEqual([]);
      expect((await list(randomUUID())).status).toBe(404);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ status: 'OPEN', closedAt: null })
        .where(eq(schema.vacancy.id, w.cloneId));
      await args.ctx.db
        .update(schema.vacancy)
        .set({
          deletedAt: args.ctx.clock.now(),
          deletedBy: w.head.id,
          deleteReason: 'тест',
        })
        .where(eq(schema.vacancy.id, w.sourceId));
      expect((await pageOf(await list(w.cloneId))).items).toEqual([]);
    });
  });

  it('names the source on the vacancy detail only for those who may see the block [§2.1, §2.3]', async () => {
    await fixture.run(async (args) => {
      const w = await cloneWorld(args);
      const lead = await addUser(args, 'TEAM_LEAD', w.verticalId);
      const hr = await addUser(args, 'HR', w.verticalId);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ teamLeadId: lead.id })
        .where(eq(schema.vacancy.id, w.cloneId));
      expect(
        (await detailRoute(args, w.head.identity)(w.cloneId)).cloneSource,
      ).toMatchObject({ vacancyId: w.sourceId });
      expect(
        (await detailRoute(args, args.identity)(w.cloneId)).cloneSource,
      ).toMatchObject({ vacancyId: null });
      for (const identity of [lead.identity, hr.identity])
        expect(
          (await detailRoute(args, identity)(w.cloneId)).cloneSource,
        ).toBeUndefined();
      expect(
        (await detailRoute(args, w.head.identity)(w.vacancyId)).cloneSource,
      ).toBeUndefined();
      await args.ctx.db
        .update(schema.vacancy)
        .set({
          status: 'CANCELLED',
          closedAt: args.ctx.clock.now(),
          cancelledAt: args.ctx.clock.now(),
        })
        .where(eq(schema.vacancy.id, w.cloneId));
      expect(
        (await detailRoute(args, w.head.identity)(w.cloneId)).cloneSource,
      ).toBeUndefined();
    });
  });

  it('hides a candidate whose source application the caller may not read [§2.2 row 1, §2.3]', async () => {
    await fixture.run(async (args) => {
      const w = await cloneWorld(args);
      const colleague = await addUser(args, 'RECRUITER', w.verticalId);
      const sourcer = await addUser(args, 'RECRUITER', w.verticalId);
      const candidateId = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: sourcer.id,
        ownerId: args.user.id,
        fullName: 'Чужа Кандидатура',
        searchName: 'чужа кандидатура',
      });
      await addApplication(args, {
        candidateId,
        vacancyId: w.sourceId,
        verticalId: w.verticalId,
        positionId: w.positionId,
        ownerId: colleague.id,
        sourcerId: sourcer.id,
        stage: 'REJECTED',
        closedReasonCode: 'SALARY_MISMATCH',
      });
      expect(
        names(
          await pageOf(await suggestionRoute(args, args.identity)(w.cloneId)),
        ),
      ).toEqual([]);
      expect(
        names(
          await pageOf(await suggestionRoute(args, w.head.identity)(w.cloneId)),
        ),
      ).toEqual(['Чужа Кандидатура']);
    });
  });

  it('refuses a cursor of another user and an Admin without the second factor [§2.3]', async () => {
    await fixture.run(async (args) => {
      const w = await cloneWorld(args);
      for (let n = 0; n < 21; n++) await w.person(`Кандидат ${n}`);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const weak = await addUser(args, 'ADMIN', null, { aal: 'aal1' });
      const first = await pageOf(
        await suggestionRoute(args, w.head.identity)(w.cloneId),
      );
      const foreign = await suggestionRoute(args, admin.identity)(
        w.cloneId,
        `?cursor=${first.nextCursor}`,
      );
      expect((await problem(foreign)).code).toBe('VALIDATION_FAILED');
      const list = await suggestionRoute(args, weak.identity)(w.cloneId);
      expect((await problem(list)).code).toBe('MFA_REQUIRED');
      const detail = await detailResponse(args, weak.identity)(w.cloneId);
      expect((await problem(detail)).code).toBe('MFA_REQUIRED');
    });
  });

  it('asks to confirm a Team Lead rejection through day 179 and not from day 180 [ROUTE-06, D216]', async () => {
    await fixture.run(async (args) => {
      const w = await cloneWorld(args);
      const lead = await addUser(args, 'TEAM_LEAD', w.verticalId);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ teamLeadId: lead.id })
        .where(eq(schema.vacancy.id, w.cloneId));
      const rejectedDaysAgo = async (name: string, days: number) => {
        const person = await w.person(name);
        await args.ctx.db
          .update(schema.application)
          .set({
            teamLeadId: lead.id,
            tlRejectedAt: new Date(
              args.ctx.clock.now().getTime() - days * 86_400_000,
            ),
          })
          .where(eq(schema.application.id, person.applicationId));
        return person.id;
      };
      const recent = await rejectedDaysAgo('День 179', 179);
      const old = await rejectedDaysAgo('День 180', 180);
      const post = createRoute(args, args.identity);
      const add = (body: object) => post({ acknowledged: [], ...body });
      const warned = await add({ candidateId: recent, vacancyId: w.cloneId });
      expect(warned.status).toBe(409);
      expect((await problem(warned)).code).toBe('TL_REJECTED_RECENTLY');
      const confirmed = await add({
        candidateId: recent,
        vacancyId: w.cloneId,
        acknowledged: ['TL_REJECTED_RECENTLY'],
      });
      expect(confirmed.status).toBe(201);
      const free = await add({ candidateId: old, vacancyId: w.cloneId });
      expect(free.status).toBe(201);
    });
  });
});
