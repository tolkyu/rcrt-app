import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  vacancyIdParamsSchema,
  VACANCY_WRITE_RATE_LIMIT,
} from '../../lib/schemas/vacancy';
import {
  PUBLISHED_VACANCY_COLUMNS,
  updatePublishedVacancySchema,
  publishedVacancyUpdatedSchema,
  type UpdatePublishedVacancyInput,
} from '../../lib/schemas/vacancy-published-edit';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { updatePublishedVacancy } from '../../server/services/vacancy-published-edit';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import {
  addPosition,
  createScenarioRunner,
  NOW,
  problem,
  rolesOf,
} from '../support/vacancy-write-harness';
import {
  createVacancyWorld,
  WORLD_OPENED_AT,
  type VacancyWorld,
} from '../support/vacancy-world';
import { startJwksFixture } from '../unit/auth/jwks-fixture';
import { connectTestDatabase, testDatabaseUrls } from './database';

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const client = postgres(urls.runtime, { max: 4, prepare: false });
let world: VacancyWorld;
let scenario: ReturnType<typeof createScenarioRunner>;
let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
let filled: string;
let cancelledDraft: string;
beforeAll(async () => {
  world = await createVacancyWorld(admin);
  scenario = createScenarioRunner(client);
  filled = await world.addVacancy({
    status: 'FILLED',
    closed_at: WORLD_OPENED_AT,
  });
  cancelledDraft = await world.addVacancy({
    status: 'CANCELLED',
    opened_at: null,
    closed_at: WORLD_OPENED_AT,
    cancelled_at: WORLD_OPENED_AT,
  });
  await admin`update app.vacancy set salary_min_minor = 100, salary_max_minor = 200, salary_currency = 'USD' where id = ${world.v.assignedOpen}`;
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await world.cleanup();
  await Promise.all([admin.end(), client.end(), jwks.stop(), fixture.close()]);
});
type Scenario = Parameters<Parameters<typeof scenario>[0]>[0];
const rowOf = async (s: Scenario, id: string) =>
  (
    await s.tx.select().from(schema.vacancy).where(eq(schema.vacancy.id, id))
  )[0]!;
async function untouched(s: Scenario, id = world.v.assignedOpen) {
  expect((await rowOf(s, id)).version).toBe(1);
  expect(
    await s.tx
      .select()
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.vacancyId, id)),
  ).toEqual([]);
  expect(
    await s.tx
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, id)),
  ).toEqual([]);
}
async function fieldValues(s: Scenario) {
  return {
    title: 'Оновлена назва',
    positionId: await addPosition(s.tx, world.verticals.v1, s.actorId),
    headcount: 2,
    seniority: 'Сеніор',
    workFormat: 'REMOTE',
    employmentType: 'Повна зайнятість',
    location: 'Київ',
    salaryMinMinor: '150',
    salaryMaxMinor: '300',
    salaryCurrency: 'EUR',
    probationDays: 60,
  } satisfies Omit<UpdatePublishedVacancyInput, 'expectedVersion'>;
}
async function applicationAt(
  s: Scenario,
  stage: (typeof schema.application.$inferInsert)['stage'],
  deleted = false,
) {
  const candidateId = randomUUID();
  await s.tx.insert(schema.candidate).values({
    id: candidateId,
    fullName: 'Кандидат D134',
    searchName: 'кандидат d134',
    verticalId: world.verticals.v1,
    sourcerId: s.actorId,
    ownerId: s.actorId,
    sourcerSince: NOW,
    lastActivityAt: NOW,
    createdBy: s.actorId,
  });
  await s.tx.insert(schema.application).values({
    candidateId,
    vacancyId: world.v.assignedOpen,
    verticalId: world.verticals.v1,
    positionId: world.positions.p1,
    stage,
    maxStageReached: 8,
    ownerId: s.actorId,
    sourcerId: s.actorId,
    sourceType: 'DIRECT',
    stageEnteredAt: NOW,
    lastActivityAt: NOW,
    closedAt: stage === 'REJECTED' || stage === 'WITHDRAWN' ? NOW : null,
    closedReasonCode: stage === 'REJECTED' ? 'DUPLICATE' : null,
    ...(deleted
      ? { deletedAt: NOW, deletedBy: s.actorId, deleteReason: 'Тест D134' }
      : {}),
  });
}

describe('published position guard [D134]', () => {
  it.each(ACTIVE_APPLICATION_STAGES)(
    'blocks an actual position change at %s without any write',
    async (stage) => {
      await scenario(async (s) => {
        const ctx = await s.as(rolesOf(world).head);
        await applicationAt(s, stage);
        const before = await rowOf(s, world.v.assignedOpen);
        const positionId = await addPosition(
          s.tx,
          world.verticals.v1,
          s.actorId,
        );
        expect(
          await problem(
            updatePublishedVacancy(ctx, world.v.assignedOpen, {
              expectedVersion: 1,
              positionId,
              headcount: 2,
            }),
          ),
        ).toEqual({ status: 409, code: 'POSITION_CHANGE_BLOCKED' });
        expect(await rowOf(s, world.v.assignedOpen)).toEqual(before);
        await untouched(s);
      });
    },
  );
  it.each(['admin', 'head'] as const)(
    '%s can change position with no active applications on OPEN and ON_HOLD',
    async (actor) => {
      for (const status of ['OPEN', 'ON_HOLD'] as const)
        await scenario(async (s) => {
          const ctx = await s.as(rolesOf(world)[actor]);
          await applicationAt(s, 'REJECTED');
          await applicationAt(s, 'WITHDRAWN');
          await applicationAt(s, 'NEW', true);
          await s.tx
            .update(schema.vacancy)
            .set({ status })
            .where(eq(schema.vacancy.id, world.v.assignedOpen));
          const before = await rowOf(s, world.v.assignedOpen);
          const positionId = await addPosition(
            s.tx,
            world.verticals.v1,
            s.actorId,
          );
          expect(
            await updatePublishedVacancy(ctx, world.v.assignedOpen, {
              expectedVersion: 1,
              positionId,
            }),
          ).toMatchObject({ version: 2 });
          expect(await rowOf(s, world.v.assignedOpen)).toMatchObject({
            positionId,
            title: before.title,
          });
        });
    },
  );
  it('preserves equal-position no-op and unrelated edits with active applications', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(rolesOf(world).head);
      await applicationAt(s, 'SUBMITTED_TO_TL');
      expect(
        await updatePublishedVacancy(ctx, world.v.assignedOpen, {
          expectedVersion: 1,
          positionId: world.positions.p1,
        }),
      ).toMatchObject({ version: 1 });
      await untouched(s);
      expect(
        await updatePublishedVacancy(ctx, world.v.assignedOpen, {
          expectedVersion: 1,
          positionId: world.positions.p1,
          headcount: 2,
        }),
      ).toMatchObject({ version: 2 });
    });
  });
  it('keeps role, stale-version and position-eligibility errors ahead of the guard', async () => {
    await scenario(async (s) => {
      await applicationAt(s, 'NEW');
      const positionId = await addPosition(s.tx, world.verticals.v1, s.actorId);
      const denied = await s.as(rolesOf(world).teamLead, {
        userId: world.users.tlA,
      });
      expect(
        await problem(
          updatePublishedVacancy(denied, world.v.assignedOpen, {
            expectedVersion: 99,
            positionId,
          }),
        ),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });
      const ctx = await s.as(rolesOf(world).head);
      expect(
        await problem(
          updatePublishedVacancy(ctx, world.v.assignedOpen, {
            expectedVersion: 99,
            positionId,
          }),
        ),
      ).toEqual({ status: 409, code: 'STALE_STATE' });
      expect(
        await problem(
          updatePublishedVacancy(ctx, world.v.assignedOpen, {
            expectedVersion: 1,
            positionId: world.positions.p2,
          }),
        ),
      ).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
      await untouched(s);
    });
  });
});
describe('published role × field write matrix [VAC-01-2b..d]', () => {
  const common = [
    'title',
    'headcount',
    'seniority',
    'workFormat',
    'employmentType',
    'location',
    'salaryMinMinor',
    'salaryMaxMinor',
    'salaryCurrency',
  ];
  for (const actor of [
    'admin',
    'head',
    'teamLead',
    'headHr',
    'recruiter',
    'hr',
    'finance',
  ] as const)
    it.each(PUBLISHED_VACANCY_COLUMNS)(
      `${actor} edits %s only with its field grant`,
      async (field) => {
        await scenario(async (s) => {
          const ctx = await s.as(rolesOf(world)[actor], {
            userId:
              actor === 'teamLead'
                ? world.users.tlA
                : actor === 'recruiter'
                  ? world.users.recA
                  : s.actorId,
          });
          const values = await fieldValues(s);
          const input = { expectedVersion: 1, [field]: values[field] };
          const allowed =
            actor === 'admin' ||
            (actor === 'head' && field !== 'probationDays') ||
            (actor === 'teamLead' && common.includes(field)) ||
            (actor === 'headHr' && field === 'probationDays');
          if (allowed) {
            expect(
              (await updatePublishedVacancy(ctx, world.v.assignedOpen, input))
                .version,
            ).toBe(2);
            const row = await rowOf(s, world.v.assignedOpen);
            expect(row[field]).toEqual(
              field === 'salaryMinMinor' || field === 'salaryMaxMinor'
                ? BigInt(values[field])
                : values[field],
            );
          } else {
            expect(
              await problem(
                updatePublishedVacancy(ctx, world.v.assignedOpen, input),
              ),
            ).toEqual({
              status: actor === 'finance' ? 404 : 403,
              code: actor === 'finance' ? 'NOT_FOUND' : 'FORBIDDEN',
            });
            await untouched(s);
          }
        });
      },
    );
  it('uses union grants at aal1, without inheriting withheld Admin rights', async () => {
    await scenario(async (s) => {
      const roles = [...rolesOf(world).admin, ...rolesOf(world).teamLead];
      const ctx = await s.as(roles, { aal: 'aal1', userId: world.users.tlA });
      expect(
        await problem(
          updatePublishedVacancy(ctx, world.v.assignedOpen, {
            expectedVersion: 1,
            title: 'Назва нова',
            probationDays: 60,
          }),
        ),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });
      await untouched(s);
      expect(
        (
          await updatePublishedVacancy(ctx, world.v.assignedOpen, {
            expectedVersion: 1,
            headcount: 2,
          })
        ).version,
      ).toBe(2);
    });
  });
  it('denies assigned/unassigned Recruiter and never treats creator as an operational grant', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(rolesOf(world).recruiter, {
        userId: world.users.recB,
      });
      for (const id of [world.v.recruiterInitiated, world.v.unassignedOpen])
        expect(
          await problem(
            updatePublishedVacancy(ctx, id, {
              expectedVersion: 1,
              headcount: 2,
            }),
          ),
        ).toEqual({ status: 403, code: 'FORBIDDEN' });
    });
  });
});
describe('visibility, status, stale, merged validation and no-op order', () => {
  it('returns equal 404 for unknown/deleted/foreign/private rows', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(rolesOf(world).head);
      for (const id of [
        randomUUID(),
        world.v.deleted,
        world.v.otherUnassigned,
        world.v.draft,
        cancelledDraft,
      ])
        expect(
          await problem(
            updatePublishedVacancy(ctx, id, {
              expectedVersion: 1,
              headcount: 2,
            }),
          ),
        ).toEqual({ status: 404, code: 'NOT_FOUND' });
      const tl = await s.as(rolesOf(world).teamLead, {
        userId: world.users.tlB,
      });
      expect(
        await problem(
          updatePublishedVacancy(tl, world.v.assignedOpen, {
            expectedVersion: 1,
            headcount: 2,
          }),
        ),
      ).toEqual({ status: 404, code: 'NOT_FOUND' });
    });
  });
  it.each(['admin', 'head', 'recruiter'] as const)(
    'own private draft/cancelled author %s gets the explicit 409 exception',
    async (actor) => {
      await scenario(async (s) => {
        const ctx = await s.as(rolesOf(world)[actor], {
          userId: world.users.admin,
        });
        for (const id of [world.v.draft, cancelledDraft]) {
          expect(
            await problem(
              updatePublishedVacancy(ctx, id, {
                expectedVersion: 99,
                probationDays: 60,
              }),
            ),
          ).toEqual({ status: 409, code: 'VACANCY_FIELDS_LOCKED' });
          await untouched(s, id);
        }
      });
    },
  );
  it.each(['filled', 'cancelled'] as const)(
    'closed %s outranks stale and salary semantics after grants',
    async (kind) => {
      await scenario(async (s) => {
        const ctx = await s.as(rolesOf(world).head);
        const id = kind === 'filled' ? filled : world.v.cancelled;
        expect(
          await problem(
            updatePublishedVacancy(ctx, id, {
              expectedVersion: 99,
              salaryMinMinor: '200',
              salaryMaxMinor: '100',
            }),
          ),
        ).toEqual({ status: 409, code: 'VACANCY_FIELDS_LOCKED' });
        await untouched(s, id);
      });
    },
  );
  it('checks unauthorized mixed fields before closed/stale and rolls back the whole request', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(rolesOf(world).headHr);
      expect(
        await problem(
          updatePublishedVacancy(ctx, filled, {
            expectedVersion: 99,
            probationDays: 60,
            title: 'Заборонена зміна',
          }),
        ),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });
      await untouched(s, filled);
    });
  });
  it('validates salary against the merged range and preserves valid zero/currency-only changes', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(rolesOf(world).head);
      for (const input of [
        { salaryMinMinor: '201' },
        { salaryMaxMinor: '99' },
        { salaryCurrency: null },
      ])
        expect(
          await problem(
            updatePublishedVacancy(ctx, world.v.assignedOpen, {
              expectedVersion: 1,
              ...input,
            }),
          ),
        ).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
      await untouched(s);
      expect(
        (
          await updatePublishedVacancy(ctx, world.v.assignedOpen, {
            expectedVersion: 1,
            salaryMinMinor: '0',
            salaryCurrency: 'EUR',
          })
        ).version,
      ).toBe(2);
      expect(await rowOf(s, world.v.assignedOpen)).toMatchObject({
        salaryMinMinor: 0n,
        salaryMaxMinor: 200n,
        salaryCurrency: 'EUR',
      });
    });
  });
  it('position errors are deferred after status/version; unchanged inactive position does not block another field', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(rolesOf(world).head);
      for (const positionId of [randomUUID(), world.positions.p2])
        await expect(
          problem(
            updatePublishedVacancy(ctx, world.v.assignedOpen, {
              expectedVersion: 1,
              positionId,
            }),
          ),
        ).resolves.toMatchObject({
          status: 400,
          code: 'VALIDATION_FAILED',
          errors: [{ path: 'body.positionId', code: 'invalid_position' }],
        });
      const inactive = await addPosition(s.tx, world.verticals.v1, s.actorId, {
        active: false,
      });
      await expect(
        problem(
          updatePublishedVacancy(ctx, world.v.assignedOpen, {
            expectedVersion: 1,
            positionId: inactive,
          }),
        ),
      ).resolves.toMatchObject({ status: 409, code: 'POSITION_INACTIVE' });
      expect(
        await problem(
          updatePublishedVacancy(ctx, world.v.assignedOpen, {
            expectedVersion: 99,
            positionId: randomUUID(),
          }),
        ),
      ).toEqual({ status: 409, code: 'STALE_STATE' });
      await s.tx
        .update(schema.position)
        .set({ isActive: false })
        .where(eq(schema.position.id, world.positions.p1));
      expect(
        (
          await updatePublishedVacancy(ctx, world.v.assignedOpen, {
            expectedVersion: 1,
            positionId: world.positions.p1,
            headcount: 2,
          })
        ).version,
      ).toBe(2);
    });
  });
  it('no-op preserves version/time/history, stale no-op stays 409, ON_HOLD stays ON_HOLD', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(rolesOf(world).head);
      const before = await rowOf(s, world.v.assignedOpen);
      expect(
        await updatePublishedVacancy(ctx, before.id, {
          expectedVersion: 1,
          title: `  ${before.title}  `,
        }),
      ).toEqual({
        id: before.id,
        version: 1,
        updatedAt: before.updatedAt.toISOString(),
      });
      await untouched(s);
      expect(
        await problem(
          updatePublishedVacancy(ctx, before.id, {
            expectedVersion: 99,
            title: before.title,
          }),
        ),
      ).toEqual({ status: 409, code: 'STALE_STATE' });
      await updatePublishedVacancy(ctx, world.v.unassignedOnHold, {
        expectedVersion: 1,
        headcount: 2,
      });
      expect((await rowOf(s, world.v.unassignedOnHold)).status).toBe('ON_HOLD');
    });
  });
});

type AuthArgs = Parameters<
  Parameters<ReturnType<typeof createAuthFixture>['run']>[0]
>[0];
function route(
  args: AuthArgs,
  identity: AuthArgs['identity'] | null = args.identity,
) {
  return createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  })(
    {
      method: 'PATCH',
      path: '/vacancies/{vacancyId}/fields',
      operationId: 'updatePublishedVacancyFields',
      permission: 'vacancy.read',
      summary: 'Published operational fields',
      tags: ['Vacancies'],
      params: vacancyIdParamsSchema,
      body: updatePublishedVacancySchema,
      response: publishedVacancyUpdatedSchema,
      errors: [403, 404, 409, 429],
    },
    (ctx, { params, body }) =>
      updatePublishedVacancy(ctx, params.vacancyId, body),
  );
}
async function httpSetup(args: AuthArgs) {
  await args.ctx.db
    .delete(schema.userRole)
    .where(eq(schema.userRole.userId, args.user.id));
  await args.ctx.db.insert(schema.userRole).values({
    userId: args.user.id,
    role: 'HEAD_RECRUITER',
    verticalId: args.user.verticalId,
  });
  const id = randomUUID();
  const positionId = await addPosition(
    args.ctx.db,
    args.user.verticalId,
    args.user.id,
  );
  await args.ctx.db.insert(schema.vacancy).values({
    id,
    verticalId: args.user.verticalId,
    positionId,
    title: 'HTTP published fields',
    status: 'OPEN',
    openedAt: NOW,
    createdBy: args.user.id,
    recruiterInitiated: true,
  });
  const call = (
    body: unknown,
    options: {
      id?: string;
      csrf?: string;
      identity?: AuthArgs['identity'] | null;
      raw?: string;
    } = {},
  ) =>
    route(
      args,
      options.identity === undefined ? args.identity : options.identity,
    )(
      new Request(`${TEST_APP_URL}/api/v1/vacancies/${id}/fields`, {
        method: 'PATCH',
        headers: {
          origin: TEST_APP_URL,
          'content-type': 'application/json',
          'x-csrf-protection': options.csrf ?? '1',
        },
        body: options.raw ?? JSON.stringify(body),
      }),
      { params: Promise.resolve({ vacancyId: options.id ?? id }) },
    );
  return { id, call };
}
describe('published fields HTTP guards', () => {
  it('CSRF/session/body/UUID/no-store/privacy guard the new route', async () => {
    await fixture.run(async (args) => {
      const { call } = await httpSetup(args);
      const saved = await call({ expectedVersion: 1, headcount: 2 });
      expect(saved.status).toBe(200);
      expect(saved.headers.get('cache-control')).toBe('private, no-store');
      expect(
        publishedVacancyUpdatedSchema.parse(await saved.json()).version,
      ).toBe(2);
      for (const [options, status, code] of [
        [{ csrf: '0' }, 403, 'CSRF_FORBIDDEN'],
        [{ id: 'bad' }, 404, 'NOT_FOUND'],
        [{ identity: null }, 401, 'UNAUTHENTICATED'],
        [{ raw: 'x'.repeat(1024 * 1024 + 1) }, 413, 'BODY_TOO_LARGE'],
      ] as const) {
        const response = await call(
          { expectedVersion: 2, headcount: 3 },
          options,
        );
        expect(response.status).toBe(status);
        expect(await response.json()).toMatchObject({ code });
      }
      const invalid = await call({
        expectedVersion: 2,
        title: 'secret-private@example.test',
        status: 'FILLED',
      });
      expect(invalid.status).toBe(400);
      expect(JSON.stringify(await invalid.json())).not.toContain(
        'secret-private',
      );
    });
  });
  it('no-op consumes exactly one shared write token; the next call is429', async () => {
    await fixture.run(async (args) => {
      const { call } = await httpSetup(args);
      for (let i = 0; i < VACANCY_WRITE_RATE_LIMIT.perUser; i++)
        expect((await call({ expectedVersion: 1, headcount: 1 })).status).toBe(
          200,
        );
      expect((await call({ expectedVersion: 1, headcount: 1 })).status).toBe(
        429,
      );
    });
  });
  it('Admin aal1 requires MFA and deactivated/revoked sessions cannot write', async () => {
    await fixture.run(async (args) => {
      const { call } = await httpSetup(args);
      await args.ctx.db
        .delete(schema.userRole)
        .where(eq(schema.userRole.userId, args.user.id));
      await args.ctx.db
        .insert(schema.userRole)
        .values({ userId: args.user.id, role: 'ADMIN', verticalId: null });
      const response = await call({ expectedVersion: 1, headcount: 2 });
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: 'MFA_REQUIRED' });
    });
    for (const kind of ['active', 'session'] as const)
      await fixture.run(async (args) => {
        const { call } = await httpSetup(args);
        if (kind === 'active')
          await args.ctx.db
            .update(schema.appUser)
            .set({ isActive: false, deactivatedAt: NOW })
            .where(eq(schema.appUser.id, args.user.id));
        else
          await args.ctx.db
            .update(schema.userSession)
            .set({ endedAt: NOW, endReason: 'LOGOUT' })
            .where(eq(schema.userSession.sessionId, args.user.sessionId));
        expect((await call({ expectedVersion: 1, headcount: 2 })).status).toBe(
          401,
        );
      });
  });
});
