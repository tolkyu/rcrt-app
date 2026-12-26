import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  vacancyDeletedSchema,
  vacancyDetailSchema,
  vacancyIdParamsSchema,
  type VacancyDetail,
} from '../../lib/schemas/vacancy';
import {
  deleteVacancySchema,
  vacancyDeletePreviewSchema,
} from '../../lib/schemas/vacancy-delete';
import * as schema from '../../server/db/schema';
import * as addresseeRepository from '../../server/repositories/event-addressees';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { getVacancyDetail } from '../../server/services/vacancy';
import {
  deleteVacancy,
  previewVacancyDelete,
} from '../../server/services/vacancy-delete';
import {
  addApplication,
  addCandidate,
  addUser,
  addVacancy,
  addVertical,
  counts,
  problem,
  world,
  type Args,
  type Identity,
  type Role,
} from '../support/application-world';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
let privileged: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
  privileged = createAuthFixture(jwks, 'migration');
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close(), privileged.close()]);
});

function routes(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const remove = defineRoute(
    {
      method: 'POST',
      path: '/vacancies/{vacancyId}/delete',
      operationId: 'deleteVacancy',
      permission: 'vacancy.read',
      requireGrant: 'vacancy.delete',
      idempotent: true,
      summary: 'Delete',
      tags: ['Vacancies'],
      params: vacancyIdParamsSchema,
      body: deleteVacancySchema,
      response: vacancyDeletedSchema,
      errors: [400, 403, 404, 409, 429],
    },
    (ctx, { params, body, idempotencyKey }) =>
      deleteVacancy(ctx, params.vacancyId, body, idempotencyKey),
  );
  const preview = defineRoute(
    {
      method: 'GET',
      path: '/vacancies/{vacancyId}/delete-preview',
      operationId: 'previewVacancyDelete',
      permission: 'vacancy.read',
      requireGrant: 'vacancy.delete',
      summary: 'Preview',
      tags: ['Vacancies'],
      params: vacancyIdParamsSchema,
      response: vacancyDeletePreviewSchema,
      errors: [403, 404, 409],
    },
    (ctx, { params }) => previewVacancyDelete(ctx, params.vacancyId),
  );
  const detail = defineRoute(
    {
      method: 'GET',
      path: '/vacancies/{vacancyId}',
      operationId: 'getVacancy',
      permission: 'vacancy.read',
      summary: 'Read',
      tags: ['Vacancies'],
      params: vacancyIdParamsSchema,
      response: vacancyDetailSchema,
      errors: [404],
    },
    (ctx, { params }) => getVacancyDetail(ctx, params.vacancyId),
  );
  const previewOf = (vacancyId: string) =>
    preview(
      new Request(
        `${TEST_APP_URL}/api/v1/vacancies/${vacancyId}/delete-preview`,
        { method: 'GET', headers: { origin: TEST_APP_URL } },
      ),
      { params: Promise.resolve({ vacancyId }) },
    );
  const baselineOf = async (vacancyId: string) => {
    const response = await previewOf(vacancyId);
    return response.ok
      ? vacancyDeletePreviewSchema.parse(await response.json()).baseline
      : 'no-preview';
  };
  return {
    baselineOf,
    detail: (vacancyId: string) =>
      detail(
        new Request(`${TEST_APP_URL}/api/v1/vacancies/${vacancyId}`, {
          method: 'GET',
          headers: { origin: TEST_APP_URL },
        }),
        { params: Promise.resolve({ vacancyId }) },
      ),
    remove: async (
      vacancyId: string,
      body: unknown,
      key: string | null = randomUUID(),
    ) =>
      remove(
        new Request(`${TEST_APP_URL}/api/v1/vacancies/${vacancyId}/delete`, {
          method: 'POST',
          headers: {
            origin: TEST_APP_URL,
            'content-type': 'application/json',
            'x-csrf-protection': '1',
            ...(key === null ? {} : { 'idempotency-key': key }),
          },
          body: JSON.stringify({
            readOnlyApplications: [],
            ...(Object.hasOwn(Object(body), 'baseline')
              ? {}
              : { baseline: await baselineOf(vacancyId) }),
            ...Object(body),
          }),
        }),
        { params: Promise.resolve({ vacancyId }) },
      ),
    preview: previewOf,
  };
}

const POOL = { action: 'POOL' } as const;
const listedAs = (application: { id: string; version: number }) => ({
  applicationId: application.id,
  expectedVersion: application.version,
});
const entry = (
  application: { id: string; version: number },
  decision: unknown = POOL,
) => ({
  applicationId: application.id,
  expectedVersion: application.version,
  decision,
});

async function scenario(args: Args) {
  const w = await world(args);
  const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
  const colleague = await addUser(args, 'RECRUITER', w.verticalId);
  const apps = [];
  for (const [owner, sourcer] of [
    [args.user.id, args.user.id],
    [args.user.id, colleague.id],
  ] as const) {
    const candidateId = await addCandidate(args, {
      verticalId: w.verticalId,
      sourcerId: sourcer,
    });
    apps.push(
      await addApplication(args, {
        candidateId,
        vacancyId: w.vacancyId,
        verticalId: w.verticalId,
        positionId: w.positionId,
        ownerId: owner,
        sourcerId: sourcer,
      }),
    );
  }
  await recountStageCounts(args.ctx.db);
  return { ...w, admin, colleague, apps };
}

async function ownVacancy(args: Args, w: Awaited<ReturnType<typeof world>>) {
  const vacancyId = await addVacancy(args, {
    verticalId: w.verticalId,
    positionId: w.positionId,
    createdBy: args.user.id,
    recruiterInitiated: true,
  });
  await args.ctx.db.insert(schema.vacancyRecruiter).values({
    vacancyId,
    userId: args.user.id,
    assignedBy: args.user.id,
  });
  return vacancyId;
}

const storedVacancy = async (args: Args, id: string) =>
  (
    await args.ctx.db
      .select()
      .from(schema.vacancy)
      .where(eq(schema.vacancy.id, id))
  )[0]!;

const applicationRow = async (args: Args, id: string) =>
  (
    await args.ctx.db
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!;

const eventTypes = async (args: Args, vacancyId: string) =>
  (
    await args.ctx.db
      .select({ type: schema.entityEvent.type })
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.vacancyId, vacancyId))
      .orderBy(asc(schema.entityEvent.id))
  ).map(({ type }) => type);

const auditActions = async (args: Args, entityIds: string[]) =>
  (await args.ctx.db.select().from(schema.auditLog))
    .filter((row) => entityIds.includes(row.entityId ?? ''))
    .map(({ action }) => action)
    .sort();

describe('POST /api/v1/vacancies/{id}/delete over HTTP [STORY-ARCH-03-1, ARCH-03, D13, D152]', () => {
  it('soft-deletes a vacancy without applications: columns, event, one audit row, number kept, 404 afterwards', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const head = w.head;
      args.at(new Date('2026-11-16T09:30:00Z'));
      const response = await routes(args, head.identity).remove(w.vacancyId, {
        expectedVersion: 1,
        applications: [],
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ id: w.vacancyId });
      const row = await storedVacancy(args, w.vacancyId);
      expect(row).toMatchObject({
        deletedBy: head.id,
        deleteReason: 'vacancy_deleted',
        version: 2,
        status: 'OPEN',
      });
      expect(row.deletedAt).toEqual(args.ctx.clock.now());
      expect(await eventTypes(args, w.vacancyId)).toEqual(['vacancy.deleted']);
      expect(await auditActions(args, [w.vacancyId])).toEqual([
        'vacancy.deleted',
      ]);
      const again = await routes(args, head.identity).preview(w.vacancyId);
      expect(again.status).toBe(404);
    });
  });

  it('closes every NEW application as pooled or rejected in one transaction: stages, reasons, counters equal the recount, events, audit', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const [first, second] = s.apps as [
        (typeof s.apps)[number],
        (typeof s.apps)[number],
      ];
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 2 });
      args.at(new Date('2026-11-16T10:00:00Z'));
      const response = await routes(args, s.head.identity).remove(s.vacancyId, {
        expectedVersion: 1,
        applications: [
          entry(first),
          entry(second, {
            action: 'REJECT',
            reasonCode: 'SALARY_MISMATCH',
            comment: 'Вакансія закрита',
          }),
        ],
      });
      expect(response.status).toBe(200);
      const [one, two] = [
        await applicationRow(args, first.id),
        await applicationRow(args, second.id),
      ];
      expect(one).toMatchObject({
        stage: 'REJECTED',
        closedReasonCode: 'VACANCY_DELETED',
        closedBy: s.head.id,
        version: 2,
      });
      expect(two).toMatchObject({
        stage: 'REJECTED',
        closedReasonCode: 'SALARY_MISMATCH',
        version: 2,
      });
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 0, REJECTED: 2 });
      await recountStageCounts(args.ctx.db);
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 0, REJECTED: 2 });
      expect(await eventTypes(args, s.vacancyId)).toEqual([
        'application.stage_changed',
        'application.stage_changed',
        'vacancy.deleted',
      ]);
      expect(
        await auditActions(args, [s.vacancyId, first.id, second.id]),
      ).toEqual([
        'application.stage_changed',
        'application.stage_changed',
        'vacancy.deleted',
      ]);
      const events = await args.ctx.db
        .select()
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, first.id));
      expect(events[0]!.payload).toMatchObject({
        from: 'NEW',
        to: 'REJECTED',
        reasonCode: 'VACANCY_DELETED',
      });
    });
  });

  it('resolves the owners of all rejected applications with one addressee query', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const [first, second] = [s.apps[0]!, s.apps[1]!];
      await args.ctx.db
        .update(schema.application)
        .set({ ownerId: s.colleague.id })
        .where(eq(schema.application.id, second.id));
      await args.ctx.db
        .update(schema.appUser)
        .set({ activatedAt: args.ctx.clock.now() });
      const api = routes(args, s.head.identity);
      const lookup = vi.spyOn(addresseeRepository, 'listActiveInVertical');
      const response = await api.remove(s.vacancyId, {
        expectedVersion: 1,
        applications: [first, second].map((app) =>
          entry(app, { action: 'REJECT', reasonCode: 'SALARY_MISMATCH' }),
        ),
      });
      expect(response.status).toBe(200);
      expect(lookup).toHaveBeenCalledTimes(1);
      lookup.mockRestore();
      for (const [app, ownerId] of [
        [first, args.user.id],
        [second, s.colleague.id],
      ] as const) {
        const [event] = await args.ctx.db
          .select()
          .from(schema.entityEvent)
          .where(eq(schema.entityEvent.applicationId, app.id));
        expect(event!.payload).toMatchObject({ recipientUserIds: [ownerId] });
      }
    });
  });

  it('keeps candidates in the talent pool after the pool decision', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await routes(args, s.head.identity).remove(s.vacancyId, {
        expectedVersion: 1,
        applications: s.apps.map((app) => entry(app)),
      });
      for (const app of s.apps) {
        const live = await args.ctx.db
          .select({ stage: schema.application.stage })
          .from(schema.application)
          .where(eq(schema.application.candidateId, app.candidateId));
        expect(live.map(({ stage }) => stage)).toEqual(['REJECTED']);
      }
    });
  });

  it('lets a Recruiter decide only for his own applications and sends the sourced and the hidden ones to the pool silently', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const vacancyId = await ownVacancy(args, w);
      const other = await addUser(args, 'RECRUITER', w.verticalId);
      const make = async (ownerId: string, sourcerId: string) => {
        const candidateId = await addCandidate(args, {
          verticalId: w.verticalId,
          sourcerId,
        });
        return addApplication(args, {
          candidateId,
          vacancyId,
          verticalId: w.verticalId,
          positionId: w.positionId,
          ownerId,
          sourcerId,
        });
      };
      const owned = await make(args.user.id, args.user.id);
      const sourced = await make(other.id, args.user.id);
      const hidden = await make(other.id, other.id);
      await recountStageCounts(args.ctx.db);
      const api = routes(args, args.identity);

      const previewed = await api.preview(vacancyId);
      expect(previewed.status).toBe(200);
      const body = (await previewed.json()) as {
        vacancyVersion: number;
        applications: { id: string; decidable: boolean }[];
      };
      expect(body.applications.map(({ id }) => id).sort()).toEqual(
        [owned.id, sourced.id].sort(),
      );
      expect(body.applications.find(({ id }) => id === owned.id)).toMatchObject(
        { decidable: true },
      );
      expect(
        body.applications.find(({ id }) => id === sourced.id),
      ).toMatchObject({ decidable: false });
      expect(JSON.stringify(body)).not.toContain(hidden.id);
      const reasons = (
        body as unknown as { rejectionReasons: { code: string }[] }
      ).rejectionReasons.map(({ code }) => code);
      expect(reasons).toHaveLength(7);
      expect(reasons).not.toContain('VACANCY_DELETED');
      expect(reasons).not.toContain('POLYGRAPH_FAILED');

      for (const attempt of [
        {
          applications: [entry(owned), entry(sourced)],
          readOnlyApplications: [],
        },
        { applications: [entry(owned)], readOnlyApplications: [] },
        {
          applications: [entry(owned)],
          readOnlyApplications: [listedAs({ ...sourced, version: 9 })],
        },
        {
          applications: [entry(owned)],
          readOnlyApplications: [listedAs(sourced), listedAs(hidden)],
        },
      ]) {
        const stale = await api.remove(vacancyId, {
          expectedVersion: 1,
          ...attempt,
        });
        expect(stale.status).toBe(409);
        expect((await problem(stale)).code).toBe('STALE_STATE');
      }

      const done = await api.remove(vacancyId, {
        expectedVersion: 1,
        applications: [
          entry(owned, { action: 'REJECT', reasonCode: 'DUPLICATE' }),
        ],
        readOnlyApplications: [listedAs(sourced)],
      });
      expect(done.status).toBe(200);
      expect(await applicationRow(args, owned.id)).toMatchObject({
        closedReasonCode: 'DUPLICATE',
        stage: 'REJECTED',
      });
      for (const app of [sourced, hidden])
        expect(await applicationRow(args, app.id)).toMatchObject({
          closedReasonCode: 'VACANCY_DELETED',
          stage: 'REJECTED',
          closedBy: args.user.id,
        });
      expect(await counts(args, vacancyId)).toEqual({ NEW: 0, REJECTED: 3 });
    });
  });

  it.each(['appeared', 'changed', 'disappeared', 'closed', 'none'] as const)(
    'answers 409 STALE_STATE without naming anything when a hidden application %s after the preview [D164]',
    async (change) => {
      await privileged.run(async (args) => {
        const w = await world(args);
        const vacancyId = await ownVacancy(args, w);
        const other = await addUser(args, 'RECRUITER', w.verticalId);
        const make = async (ownerId: string) =>
          addApplication(args, {
            candidateId: await addCandidate(args, {
              verticalId: w.verticalId,
              sourcerId: ownerId,
            }),
            vacancyId,
            verticalId: w.verticalId,
            positionId: w.positionId,
            ownerId,
            sourcerId: ownerId,
          });
        const owned = await make(args.user.id);
        const hidden = await make(other.id);
        await recountStageCounts(args.ctx.db);
        const api = routes(args, args.identity);
        const baseline = await api.baselineOf(vacancyId);
        const touch = (set: Partial<typeof schema.application.$inferInsert>) =>
          args.ctx.db
            .update(schema.application)
            .set(set)
            .where(eq(schema.application.id, hidden.id));
        const added = change === 'appeared' ? await make(other.id) : null;
        if (change === 'changed') await touch({ version: 7 });
        if (change === 'disappeared')
          await touch({
            deletedAt: args.ctx.clock.now(),
            deletedBy: other.id,
            deleteReason: 'fixture deletion',
          });
        if (change === 'closed')
          await touch({
            stage: 'WITHDRAWN',
            closedAt: args.ctx.clock.now(),
            version: 2,
          });
        await recountStageCounts(args.ctx.db);
        const before = await counts(args, vacancyId);

        const response = await api.remove(vacancyId, {
          expectedVersion: 1,
          baseline,
          applications: [entry(owned)],
        });

        if (change === 'none') {
          expect(response.status).toBe(200);
          expect(await applicationRow(args, hidden.id)).toMatchObject({
            stage: 'REJECTED',
            closedReasonCode: 'VACANCY_DELETED',
          });
          return;
        }
        expect(response.status).toBe(409);
        const text = await response.text();
        expect(JSON.parse(text)).toMatchObject({ code: 'STALE_STATE' });
        for (const secret of [
          hidden.id,
          hidden.candidateId,
          added?.id,
          added?.candidateId,
        ])
          if (secret) expect(text).not.toContain(secret);
        expect((await storedVacancy(args, vacancyId)).deletedAt).toBeNull();
        expect(await counts(args, vacancyId)).toEqual(before);
        expect(await eventTypes(args, vacancyId)).toEqual([]);
        const fresh = await api.remove(vacancyId, {
          expectedVersion: 1,
          applications: [entry(owned)],
        });
        expect(fresh.status).toBe(200);
      });
    },
  );

  it('answers 409 STALE_STATE to a baseline of another actor or another vacancy and to a forged one [D164]', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, s.head.identity);
      const otherVacancy = await ownVacancy(args, s);
      for (const baseline of [
        await routes(args, s.admin.identity).baselineOf(s.vacancyId),
        await api.baselineOf(otherVacancy),
        'forged',
      ]) {
        const response = await api.remove(s.vacancyId, {
          expectedVersion: 1,
          baseline,
          applications: s.apps.map((app) => entry(app)),
        });
        expect(response.status).toBe(409);
        expect((await problem(response)).code).toBe('STALE_STATE');
      }
      expect((await storedVacancy(args, s.vacancyId)).deletedAt).toBeNull();
    });
  });

  it.each([
    { stage: 'REJECTED', maxStageReached: 5, hidden: false },
    { stage: 'WITHDRAWN', maxStageReached: 4, hidden: false },
    { stage: 'PROBATION_PASSED', maxStageReached: 8, hidden: false },
    { stage: 'PROBATION_FAILED', maxStageReached: 7, hidden: false },
    { stage: 'NEW', maxStageReached: 4, hidden: false },
    { stage: 'POLYGRAPH', maxStageReached: 5, hidden: false },
    { stage: 'REJECTED', maxStageReached: 5, hidden: true },
  ] as const)(
    'historical guard blocks Admin and Head preview, submit and flag: $stage rank$maxStageReached hidden$hidden',
    async ({ stage, maxStageReached, hidden }) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        const candidateId = await addCandidate(args, {
          verticalId: s.verticalId,
          sourcerId: args.user.id,
        });
        const historical = await addApplication(args, {
          candidateId,
          vacancyId: s.vacancyId,
          verticalId: s.verticalId,
          positionId: s.positionId,
          ownerId: args.user.id,
          sourcerId: args.user.id,
          stage,
          maxStageReached,
          ...(stage === 'NEW' || stage === 'POLYGRAPH'
            ? {}
            : { closedAt: args.ctx.clock.now() }),
        });
        if (hidden)
          await args.ctx.db
            .update(schema.candidate)
            .set({
              deletedAt: args.ctx.clock.now(),
              deletedBy: args.user.id,
              deleteReason: 'fixture historical deletion',
            })
            .where(eq(schema.candidate.id, candidateId));
        await recountStageCounts(args.ctx.db);
        const before = {
          vacancy: await storedVacancy(args, s.vacancyId),
          historical: await applicationRow(args, historical.id),
          first: await applicationRow(args, s.apps[0]!.id),
          counters: await counts(args, s.vacancyId),
          events: await eventTypes(args, s.vacancyId),
          audit: await auditActions(args, [
            s.vacancyId,
            historical.id,
            ...s.apps.map(({ id }) => id),
          ]),
        };
        for (const identity of [s.head.identity, s.admin.identity]) {
          const api = routes(args, identity);
          const detail = vacancyDetailSchema.parse(
            await (await api.detail(s.vacancyId)).json(),
          );
          expect(detail.canDelete).toBe(false);
          const preview = await api.preview(s.vacancyId);
          const removed = await api.remove(s.vacancyId, {
            expectedVersion: 1,
            applications: s.apps.map((app) => entry(app)),
          });
          for (const response of [preview, removed]) {
            expect(response.status).toBe(409);
            const failure: unknown = await response.json();
            expect(failure).toMatchObject({
              code: 'VACANCY_HAS_ACTIVE_APPLICATIONS',
            });
            const serialized = JSON.stringify(failure);
            expect(serialized).not.toContain(historical.id);
            expect(serialized).not.toContain(candidateId);
            expect(serialized).not.toMatch(
              /"(?:applications|count|hiddenCount|details)"/,
            );
          }
        }
        expect(await storedVacancy(args, s.vacancyId)).toEqual(before.vacancy);
        expect(await applicationRow(args, historical.id)).toEqual(
          before.historical,
        );
        expect(await applicationRow(args, s.apps[0]!.id)).toEqual(before.first);
        expect(await counts(args, s.vacancyId)).toEqual(before.counters);
        expect(await eventTypes(args, s.vacancyId)).toEqual(before.events);
        expect(
          await auditActions(args, [
            s.vacancyId,
            historical.id,
            ...s.apps.map(({ id }) => id),
          ]),
        ).toEqual(before.audit);
      });
    },
  );

  it.each(['REJECTED', 'WITHDRAWN'] as const)(
    'historical guard allows terminal at NEW rank1: %s for Admin and Head',
    async (stage) => {
      for (const role of ['HEAD_RECRUITER', 'ADMIN'] as const)
        await fixture.run(async (args) => {
          const s = await scenario(args);
          const candidateId = await addCandidate(args, {
            verticalId: s.verticalId,
            sourcerId: args.user.id,
          });
          const closed = await addApplication(args, {
            candidateId,
            vacancyId: s.vacancyId,
            verticalId: s.verticalId,
            positionId: s.positionId,
            ownerId: args.user.id,
            sourcerId: args.user.id,
            stage,
            maxStageReached: 1,
          });
          await recountStageCounts(args.ctx.db);
          const before = await applicationRow(args, closed.id);
          const api = routes(
            args,
            role === 'ADMIN' ? s.admin.identity : s.head.identity,
          );
          expect(
            vacancyDetailSchema.parse(
              await (await api.detail(s.vacancyId)).json(),
            ).canDelete,
          ).toBe(true);
          expect((await api.preview(s.vacancyId)).status).toBe(200);
          expect(
            (
              await api.remove(s.vacancyId, {
                expectedVersion: 1,
                applications: s.apps.map((app) => entry(app)),
              })
            ).status,
          ).toBe(200);
          expect(await applicationRow(args, closed.id)).toEqual(before);
        });
    },
  );

  it('historical guard excludes previously soft-deleted pastNEW rows for Admin and Head', async () => {
    for (const role of ['HEAD_RECRUITER', 'ADMIN'] as const)
      await fixture.run(async (args) => {
        const s = await scenario(args);
        const candidateId = await addCandidate(args, {
          verticalId: s.verticalId,
          sourcerId: args.user.id,
        });
        const historical = await addApplication(args, {
          candidateId,
          vacancyId: s.vacancyId,
          verticalId: s.verticalId,
          positionId: s.positionId,
          ownerId: args.user.id,
          sourcerId: args.user.id,
          stage: 'REJECTED',
          maxStageReached: 5,
          deletedAt: args.ctx.clock.now(),
          deletedBy: args.user.id,
          deleteReason: 'fixture historical deletion',
        });
        const before = await applicationRow(args, historical.id);
        await recountStageCounts(args.ctx.db);
        const api = routes(
          args,
          role === 'ADMIN' ? s.admin.identity : s.head.identity,
        );
        expect(
          vacancyDetailSchema.parse(
            await (await api.detail(s.vacancyId)).json(),
          ).canDelete,
        ).toBe(true);
        expect((await api.preview(s.vacancyId)).status).toBe(200);
        expect(
          (
            await api.remove(s.vacancyId, {
              expectedVersion: 1,
              applications: s.apps.map((app) => entry(app)),
            })
          ).status,
        ).toBe(200);
        expect(await applicationRow(args, historical.id)).toEqual(before);
      });
  });

  it('historical guard rechecks returned-to-NEW history after a successful preview', async () => {
    for (const role of ['HEAD_RECRUITER', 'ADMIN'] as const)
      await privileged.run(async (args) => {
        const s = await scenario(args);
        const api = routes(
          args,
          role === 'ADMIN' ? s.admin.identity : s.head.identity,
        );
        expect((await api.preview(s.vacancyId)).status).toBe(200);
        const first = s.apps[0]!;
        await args.ctx.db
          .update(schema.application)
          .set({ maxStageReached: 4, version: 2 })
          .where(eq(schema.application.id, first.id));
        expect(
          (
            await api.remove(s.vacancyId, {
              expectedVersion: 1,
              applications: s.apps.map((app) => entry(app)),
            })
          ).status,
        ).toBe(409);
        expect(await applicationRow(args, first.id)).toMatchObject({
          stage: 'NEW',
          maxStageReached: 4,
          version: 2,
        });
        expect((await storedVacancy(args, s.vacancyId)).deletedAt).toBeNull();
        expect(await counts(args, s.vacancyId)).toEqual({ NEW: 2 });
        expect(await eventTypes(args, s.vacancyId)).toEqual([]);
        expect(await auditActions(args, [s.vacancyId, first.id])).toEqual([]);
      });
  });

  it('offers the delete control only where the delete would not be refused', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, s.head.identity);
      const offered = async () =>
        ((await (await api.detail(s.vacancyId)).json()) as VacancyDetail)
          .canDelete;
      expect(await offered()).toBe(true);
      const candidateId = await addCandidate(args, {
        verticalId: s.verticalId,
        sourcerId: args.user.id,
      });
      await addApplication(args, {
        candidateId,
        vacancyId: s.vacancyId,
        verticalId: s.verticalId,
        positionId: s.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        stage: 'POLYGRAPH',
        maxStageReached: 5,
      });
      expect(await offered()).toBe(false);
    });
  });

  it('refuses with 409 VACANCY_HAS_ACTIVE_APPLICATIONS when one application is past NEW and changes nothing', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const candidateId = await addCandidate(args, {
        verticalId: s.verticalId,
        sourcerId: args.user.id,
      });
      await addApplication(args, {
        candidateId,
        vacancyId: s.vacancyId,
        verticalId: s.verticalId,
        positionId: s.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        stage: 'POLYGRAPH',
        maxStageReached: 5,
      });
      await recountStageCounts(args.ctx.db);
      const api = routes(args, s.head.identity);
      const previewed = await api.preview(s.vacancyId);
      expect(previewed.status).toBe(409);
      expect((await problem(previewed)).code).toBe(
        'VACANCY_HAS_ACTIVE_APPLICATIONS',
      );
      const response = await api.remove(s.vacancyId, {
        expectedVersion: 1,
        applications: s.apps.map((app) => entry(app)),
      });
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe(
        'VACANCY_HAS_ACTIVE_APPLICATIONS',
      );
      expect((await storedVacancy(args, s.vacancyId)).deletedAt).toBeNull();
      expect((await applicationRow(args, s.apps[0]!.id)).stage).toBe('NEW');
      expect(await counts(args, s.vacancyId)).toEqual({
        NEW: 2,
        POLYGRAPH: 1,
      });
    });
  });

  it('answers 403 to a Recruiter whose own vacancy has an application past NEW, even a closed one', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const vacancyId = await ownVacancy(args, w);
      const candidateId = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: args.user.id,
      });
      await addApplication(args, {
        candidateId,
        vacancyId,
        verticalId: w.verticalId,
        positionId: w.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        stage: 'REJECTED',
      });
      const api = routes(args, args.identity);
      expect(
        vacancyDetailSchema.parse(await (await api.detail(vacancyId)).json())
          .canDelete,
      ).toBe(false);
      expect((await api.preview(vacancyId)).status).toBe(403);
      expect(
        (await api.remove(vacancyId, { expectedVersion: 1, applications: [] }))
          .status,
      ).toBe(403);
    });
  });

  it('answers 409 STALE_STATE for a stale vacancy version, a stale application version, a missing decision and an unknown application, and keeps everything', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const [first, second] = s.apps as [
        (typeof s.apps)[number],
        (typeof s.apps)[number],
      ];
      const api = routes(args, s.head.identity);
      const attempts = [
        { expectedVersion: 2, applications: [entry(first), entry(second)] },
        {
          expectedVersion: 1,
          applications: [entry({ id: first.id, version: 9 }), entry(second)],
        },
        { expectedVersion: 1, applications: [entry(first)] },
        {
          expectedVersion: 1,
          applications: [
            entry(first),
            entry(second),
            entry({ id: randomUUID(), version: 1 }),
          ],
        },
      ];
      for (const attempt of attempts) {
        const response = await api.remove(s.vacancyId, attempt);
        expect(response.status).toBe(409);
        expect((await problem(response)).code).toBe('STALE_STATE');
      }
      expect((await storedVacancy(args, s.vacancyId)).deletedAt).toBeNull();
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 2 });
      expect(await eventTypes(args, s.vacancyId)).toEqual([]);
    });
  });

  it('rolls everything back when the last statement fails', async () => {
    await privileged.run(async (args) => {
      const s = await scenario(args);
      await args.ctx.db.execute(
        `create function pg_temp.refuse_delete() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$` as never,
      );
      await args.ctx.db.execute(
        `create trigger refuse_delete before update on app.vacancy for each row when (new.deleted_at is not null) execute function pg_temp.refuse_delete()` as never,
      );
      const response = await routes(args, s.head.identity).remove(s.vacancyId, {
        expectedVersion: 1,
        applications: s.apps.map((app) => entry(app)),
      });
      expect(response.status).toBe(500);
      expect((await applicationRow(args, s.apps[0]!.id)).stage).toBe('NEW');
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 2 });
      expect(await eventTypes(args, s.vacancyId)).toEqual([]);
    });
  });

  it('validates the decisions: unknown, inactive-or-system-only and comment-required reasons give 400 with the path of the decision', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const [first, second] = s.apps as [
        (typeof s.apps)[number],
        (typeof s.apps)[number],
      ];
      const api = routes(args, s.head.identity);
      const body = (decisions: [unknown, unknown]) => ({
        expectedVersion: 1,
        applications: [entry(first, decisions[0]), entry(second, decisions[1])],
      });
      const cases: [unknown, unknown, string, string][] = [
        [
          { action: 'REJECT', reasonCode: 'NO_SUCH_REASON' },
          POOL,
          'body.applications.0.decision.reasonCode',
          'unknown_reason',
        ],
        [
          POOL,
          { action: 'REJECT', reasonCode: 'VACANCY_DELETED' },
          'body.applications.1.decision.reasonCode',
          'unknown_reason',
        ],
        [
          { action: 'REJECT', reasonCode: 'OTHER' },
          POOL,
          'body.applications.0.decision.comment',
          'required',
        ],
      ];
      for (const [a, b, path, code] of cases) {
        const response = await api.remove(s.vacancyId, body([a, b]));
        expect(response.status).toBe(400);
        expect((await problem(response)).errors).toContainEqual({ path, code });
      }
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 2 });
    });
  });

  it('answers 400 to a body outside the contract and to a duplicate application', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const first = s.apps[0]!;
      const api = routes(args, s.head.identity);
      const bodies = [
        { expectedVersion: 1, applications: [], extra: true },
        {
          expectedVersion: 1,
          applications: [entry(first, { action: 'MOVE', vacancyId: 'x' })],
        },
        {
          expectedVersion: 1,
          applications: [
            {
              ...entry(first),
              decision: { action: 'POOL', reasonCode: 'DUPLICATE' },
            },
          ],
        },
        {
          expectedVersion: 1,
          applications: [entry(first), entry(first)],
        },
        { applications: [] },
        { expectedVersion: 1, applications: [], baseline: undefined },
        { expectedVersion: 1, applications: [], baseline: '' },
      ];
      for (const body of bodies)
        expect((await api.remove(s.vacancyId, body)).status).toBe(400);
    });
  });

  it('replays one Idempotency-Key as the same answer and refuses the key with another body', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, s.head.identity);
      const key = randomUUID();
      const baseline = await api.baselineOf(s.vacancyId);
      const body = {
        expectedVersion: 1,
        baseline,
        applications: s.apps.map((app) => entry(app)),
      };
      const first = await api.remove(s.vacancyId, body, key);
      const second = await api.remove(s.vacancyId, body, key);
      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(await second.json()).toEqual({ id: s.vacancyId });
      const reused = await api.remove(
        s.vacancyId,
        { expectedVersion: 1, baseline, applications: [] },
        key,
      );
      expect(reused.status).toBe(409);
      expect((await problem(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 0, REJECTED: 2 });
      expect(await eventTypes(args, s.vacancyId)).toHaveLength(3);
    });
  });

  it('requires the Idempotency-Key', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const response = await routes(args, s.head.identity).remove(
        s.vacancyId,
        { expectedVersion: 1, applications: [] },
        null,
      );
      expect(response.status).toBe(400);
    });
  });

  it('lets Admin at aal2 delete, and answers 401 MFA_REQUIRED at aal1', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const aal1 = await addUser(args, 'ADMIN', null);
      const denied = await routes(args, aal1.identity).remove(s.vacancyId, {
        expectedVersion: 1,
        applications: [],
      });
      expect(denied.status).toBe(401);
      expect((await problem(denied)).code).toBe('MFA_REQUIRED');
      const response = await routes(args, s.admin.identity).remove(
        s.vacancyId,
        {
          expectedVersion: 1,
          applications: s.apps.map((app) => entry(app)),
        },
      );
      expect(response.status).toBe(200);
    });
  });

  it.each<[Role, number]>([
    ['TEAM_LEAD', 403],
    ['HR', 403],
    ['HEAD_HR', 403],
    ['FINANCE', 404],
  ])('answers %s with %i on delete and preview', async (role, status) => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const actor = await addUser(
        args,
        role,
        role === 'FINANCE' ? null : s.verticalId,
        { aal: 'aal2' },
      );
      const api = routes(args, actor.identity);
      expect(
        (
          await api.remove(s.vacancyId, {
            expectedVersion: 1,
            applications: [],
          })
        ).status,
      ).toBe(status);
      expect((await api.preview(s.vacancyId)).status).toBe(status);
      expect((await storedVacancy(args, s.vacancyId)).deletedAt).toBeNull();
    });
  });

  it('answers 404 to a Head Recruiter of another vertical and 403 to a Recruiter who did not initiate the vacancy', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const crypto = await addVertical(args);
      const outsider = await addUser(args, 'HEAD_RECRUITER', crypto);
      const body = { expectedVersion: 1, applications: [] };
      expect(
        (await routes(args, outsider.identity).remove(s.vacancyId, body))
          .status,
      ).toBe(404);
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: s.vacancyId,
        userId: args.user.id,
        assignedBy: s.head.id,
      });
      const api = routes(args, args.identity);
      expect((await api.remove(s.vacancyId, body)).status).toBe(403);
      expect((await api.preview(s.vacancyId)).status).toBe(403);
      expect((await storedVacancy(args, s.vacancyId)).deletedAt).toBeNull();
    });
  });

  it('answers 404 for a vacancy the Recruiter cannot read and for an unknown id', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const held = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: w.positionId,
        createdBy: w.head.id,
        status: 'ON_HOLD',
      });
      const body = { expectedVersion: 1, applications: [] };
      const api = routes(args, args.identity);
      expect((await api.remove(held, body)).status).toBe(404);
      expect((await api.remove(randomUUID(), body)).status).toBe(404);
      expect((await api.preview(randomUUID())).status).toBe(404);
    });
  });

  it('answers 409 VACANCY_IS_DRAFT to the author of a draft and 404 to everyone else', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const draft = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: w.positionId,
        createdBy: w.head.id,
        status: 'DRAFT',
      });
      const body = { expectedVersion: 1, applications: [] };
      const author = await routes(args, w.head.identity).remove(draft, body);
      expect(author.status).toBe(409);
      expect((await problem(author)).code).toBe('VACANCY_IS_DRAFT');
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      expect(
        (await routes(args, admin.identity).remove(draft, body)).status,
      ).toBe(404);
      expect((await storedVacancy(args, draft)).deletedAt).toBeNull();
    });
  });

  it.each(['ON_HOLD', 'FILLED', 'CANCELLED'] as const)(
    'deletes a %s vacancy under the same rule',
    async (status) => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const vacancyId = await addVacancy(args, {
          verticalId: w.verticalId,
          positionId: w.positionId,
          createdBy: w.head.id,
          status,
        });
        const response = await routes(args, w.head.identity).remove(vacancyId, {
          expectedVersion: 1,
          applications: [],
        });
        expect(response.status).toBe(200);
        expect((await storedVacancy(args, vacancyId)).status).toBe(status);
      });
    },
  );
});
