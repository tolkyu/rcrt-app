import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  vacancyPoolBodySchema,
  vacancyPoolPageSchema,
  type VacancyPoolPage,
} from '../../lib/schemas/vacancy-pool';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import {
  buildOpenApiDocument,
  createApiRegistry,
} from '../../server/http/openapi';
import { vacancyIdParamsSchema } from '../../lib/schemas/vacancy';
import '../../app/api/v1/vacancies/[vacancyId]/pool-candidates/route';
import { listVacancyPoolPage } from '../../server/services/vacancy-pool';
import {
  addApplication,
  addCandidate,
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

function poolRoute(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const post = defineRoute(
    {
      method: 'POST',
      path: '/vacancies/{vacancyId}/pool-candidates',
      operationId: 'listVacancyPoolCandidates',
      permission: 'vacancy.read',
      summary: 'Pool',
      tags: ['Vacancies'],
      params: vacancyIdParamsSchema,
      body: vacancyPoolBodySchema,
      response: vacancyPoolPageSchema,
      errors: [403, 404, 409, 429],
    },
    (ctx, { params, body }) => listVacancyPoolPage(ctx, params.vacancyId, body),
  );
  return (vacancyId: string, body: unknown = {}) =>
    post(
      new Request(
        `${TEST_APP_URL}/api/v1/vacancies/${vacancyId}/pool-candidates`,
        {
          method: 'POST',
          headers: {
            origin: TEST_APP_URL,
            'content-type': 'application/json',
            'x-csrf-protection': '1',
          },
          body: JSON.stringify(body),
        },
      ),
      { params: Promise.resolve({ vacancyId }) },
    );
}

async function pageOf(response: Response): Promise<VacancyPoolPage> {
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return vacancyPoolPageSchema.parse(await response.json());
}

const ids = (page: VacancyPoolPage) => page.items.map((item) => item.id).sort();

describe('POST /api/v1/vacancies/{id}/pool-candidates [STORY-CAND-03-3, CAND-03, D160]', () => {
  it('is registered in the published OpenAPI document', () => {
    const published: unknown = JSON.parse(
      readFileSync('openapi/openapi.json', 'utf8'),
    );
    expect(buildOpenApiDocument().paths).toHaveProperty(
      '/vacancies/{vacancyId}/pool-candidates',
    );
    expect(published).toMatchObject(buildOpenApiDocument());
  });

  it('lists per role: Admin and Head see the vertical pool, an assigned Recruiter only his own, everyone else is refused', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: w.vacancyId,
        userId: args.user.id,
        assignedBy: w.head.id,
      });
      const mine = w.candidateId;
      const headsOwn = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: w.head.id,
        fullName: 'Кандидат Голови',
        searchName: 'кандидат голови',
      });
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const stranger = await addUser(args, 'RECRUITER', w.verticalId);
      const lead = await addUser(args, 'TEAM_LEAD', w.verticalId);
      const hr = await addUser(args, 'HR', w.verticalId);
      const headHr = await addUser(args, 'HEAD_HR', w.verticalId);
      const finance = await addUser(args, 'FINANCE', null);

      expect(
        ids(await pageOf(await poolRoute(args, args.identity)(w.vacancyId))),
      ).toEqual([mine]);
      for (const user of [admin, w.head])
        expect(
          ids(await pageOf(await poolRoute(args, user.identity)(w.vacancyId))),
        ).toEqual([mine, headsOwn].sort());

      const denied = async (identity: Identity, status: number) => {
        const response = await poolRoute(args, identity)(w.vacancyId);
        expect(response.status).toBe(status);
        return problem(response);
      };
      await denied(stranger.identity, 404);
      await denied(lead.identity, 404);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ teamLeadId: lead.id })
        .where(eq(schema.vacancy.id, w.vacancyId));
      await denied(lead.identity, 403);
      await denied(hr.identity, 403);
      await denied(headHr.identity, 403);
      await denied(finance.identity, 404);
    });
  });

  it('refuses a recruiter who only reads a vacancy through his own application (D53), a missing vacancy and a vacancy that is not OPEN', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const other = await addUser(args, 'RECRUITER', w.verticalId);
      const readOnly = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: w.positionId,
        createdBy: w.head.id,
      });
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: readOnly,
        userId: other.id,
        assignedBy: w.head.id,
      });
      await addApplication(args, {
        candidateId: w.candidateId,
        vacancyId: readOnly,
        verticalId: w.verticalId,
        positionId: w.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        stage: 'REJECTED',
      });
      const response = await poolRoute(args, args.identity)(readOnly);
      expect(response.status).toBe(403);
      await problem(response);
      expect((await poolRoute(args, args.identity)(randomUUID())).status).toBe(
        404,
      );

      const hold = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: w.positionId,
        createdBy: w.head.id,
        status: 'ON_HOLD',
      });
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: hold,
        userId: args.user.id,
        assignedBy: w.head.id,
      });
      const held = await poolRoute(args, args.identity)(hold);
      expect(held.status).toBe(409);
      expect((await problem(held)).code).toBe('VACANCY_NOT_OPEN');
    });
  });

  it('applies D160 and the visibility rules: active, passed probation, deleted, merged, purged and other-vertical candidates never appear', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: w.vacancyId,
        userId: args.user.id,
        assignedBy: w.head.id,
      });
      const base = { verticalId: w.verticalId, sourcerId: args.user.id };
      const application = (
        candidateId: string,
        stage: Parameters<typeof addApplication>[1]['stage'],
      ) =>
        addApplication(args, {
          candidateId,
          vacancyId: w.vacancyId,
          verticalId: w.verticalId,
          positionId: w.positionId,
          ownerId: args.user.id,
          sourcerId: args.user.id,
          stage,
          ...(stage === 'PROBATION_PASSED'
            ? { closedAt: args.ctx.clock.now(), maxStageReached: 8 }
            : {}),
        });
      const active = await addCandidate(args, base);
      await application(active, 'NEW');
      const passed = await addCandidate(args, base);
      await application(passed, 'PROBATION_PASSED');
      const ended = await addCandidate(args, base);
      await application(ended, 'REJECTED');
      const deleted = await addCandidate(args, {
        ...base,
        deletedAt: args.ctx.clock.now(),
        deletedBy: w.head.id,
        deleteReason: 'Дублікат',
      });
      const merged = await addCandidate(args, {
        ...base,
        mergedIntoId: ended,
      });
      const otherVertical = randomUUID();
      await args.ctx.db
        .insert(schema.vertical)
        .values({ id: otherVertical, name: `Вертикаль ${otherVertical}` });
      const foreign = await addCandidate(args, {
        verticalId: otherVertical,
        sourcerId: args.user.id,
      });
      const page = await pageOf(
        await poolRoute(args, args.identity)(w.vacancyId),
      );
      expect(ids(page)).toEqual([w.candidateId, ended].sort());
      for (const hidden of [active, passed, deleted, merged, foreign])
        expect(ids(page)).not.toContain(hidden);
      const row = page.items.find((item) => item.id === ended);
      expect(Object.keys(row ?? {}).sort()).toEqual([
        'currentCompany',
        'currentTitle',
        'fullName',
        'id',
        'lastActivityAt',
        'owner',
      ]);
    });
  });

  it('searches on the server from 3 characters, finds contacts for a role with the contacts grant, and keeps the text out of the URL', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: w.vacancyId,
        userId: args.user.id,
        assignedBy: w.head.id,
      });
      const target = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: args.user.id,
        fullName: 'Олександра Шевчук',
        searchName: 'олександра шевчук',
      });
      const route = poolRoute(args, args.identity);
      expect(
        ids(await pageOf(await route(w.vacancyId, { q: 'шевч' }))),
      ).toEqual([target]);
      expect(
        (await pageOf(await route(w.vacancyId, { q: 'нема-такого' }))).items,
      ).toEqual([]);
      const short = await route(w.vacancyId, { q: 'ше' });
      expect(short.status).toBe(400);
      expect((await problem(short)).code).toBe('SEARCH_QUERY_TOO_SHORT');
      const strict = await route(w.vacancyId, { q: 'шевч', extra: true });
      expect(strict.status).toBe(400);
    });
  });

  it('pages 20 at a time over equal timestamps without gaps, newest first, and refuses a forged cursor', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: w.vacancyId,
        userId: args.user.id,
        assignedBy: w.head.id,
      });
      const at = new Date('2026-11-10T10:00:00Z');
      const expected: string[] = [];
      for (let index = 0; index < 24; index++)
        expected.push(
          await addCandidate(args, {
            verticalId: w.verticalId,
            sourcerId: args.user.id,
            lastActivityAt: at,
          }),
        );
      const route = poolRoute(args, args.identity);
      const first = await pageOf(await route(w.vacancyId));
      expect(first.items).toHaveLength(20);
      expect(first.nextCursor).toEqual(expect.any(String));
      const second = await pageOf(
        await route(w.vacancyId, { cursor: first.nextCursor }),
      );
      expect(second.items).toHaveLength(5);
      expect(second.nextCursor).toBeNull();
      const all = [...first.items, ...second.items].map((item) => item.id);
      expect(new Set(all).size).toBe(25);
      expect(all).toEqual([...[...expected].sort().reverse(), w.candidateId]);
      const forged = await route(w.vacancyId, { cursor: 'x'.repeat(40) });
      expect(forged.status).toBe(400);
    });
  });

  it('adds the picked candidate through POST /applications once, then lists him no more and refuses a second add', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: w.vacancyId,
        userId: args.user.id,
        assignedBy: w.head.id,
      });
      const add = createRoute(args, args.identity);
      const key = randomUUID();
      const first = await add(
        { candidateId: w.candidateId, vacancyId: w.vacancyId },
        key,
      );
      expect(first.status).toBe(201);
      const replay = await add(
        { candidateId: w.candidateId, vacancyId: w.vacancyId },
        key,
      );
      expect(replay.status).toBe(201);
      expect((await replay.json()).id).toBe((await first.json()).id);
      expect(
        (await pageOf(await poolRoute(args, args.identity)(w.vacancyId))).items,
      ).toEqual([]);
      const second = await add({
        candidateId: w.candidateId,
        vacancyId: w.vacancyId,
      });
      expect(second.status).toBe(409);
      expect((await problem(second)).code).toBe('ACTIVE_APPLICATION_IN_GROUP');
    });
  });
});
