import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  applicationSchema,
  rejectApplicationSchema,
  applicationIdParamsSchema,
  withdrawApplicationSchema,
} from '../../lib/schemas/application';
import * as schema from '../../server/db/schema';
import { loadAuthContext } from '../../server/context/request-context';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import {
  rejectApplication,
  withdrawApplication,
} from '../../server/services/application-close';
import {
  getVacancyStageCounts,
  listVacancyApplicationPage,
} from '../../server/services/vacancy-application';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import {
  addCandidate,
  addUser,
  addVacancy,
  addVertical,
  counts,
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
  const reject = defineRoute(
    {
      method: 'POST',
      path: '/applications/{applicationId}/reject',
      operationId: 'rejectApplication',
      permission: 'application.read',
      requireGrant: 'application.reject.recruiting',
      idempotent: true,
      summary: 'Reject',
      tags: ['Applications'],
      params: applicationIdParamsSchema,
      body: rejectApplicationSchema,
      response: applicationSchema,
      errors: [400, 403, 404, 409, 429],
    },
    (ctx, { params, body, idempotencyKey }) =>
      rejectApplication(ctx, params.applicationId, body, idempotencyKey),
  );
  const withdraw = defineRoute(
    {
      method: 'POST',
      path: '/applications/{applicationId}/withdraw',
      operationId: 'withdrawApplication',
      permission: 'application.read',
      requireGrant: 'application.withdraw',
      idempotent: true,
      summary: 'Withdraw',
      tags: ['Applications'],
      params: applicationIdParamsSchema,
      body: withdrawApplicationSchema,
      response: applicationSchema,
      errors: [400, 403, 404, 409, 429],
    },
    (ctx, { params, body, idempotencyKey }) =>
      withdrawApplication(ctx, params.applicationId, body, idempotencyKey),
  );
  const send =
    (handler: typeof reject, action: 'reject' | 'withdraw') =>
    (applicationId: string, body: unknown, key: string | null = randomUUID()) =>
      handler(
        new Request(
          `${TEST_APP_URL}/api/v1/applications/${applicationId}/${action}`,
          {
            method: 'POST',
            headers: {
              origin: TEST_APP_URL,
              'content-type': 'application/json',
              'x-csrf-protection': '1',
              ...(key === null ? {} : { 'idempotency-key': key }),
            },
            body: JSON.stringify(body),
          },
        ),
        { params: Promise.resolve({ applicationId }) },
      );
  return {
    reject: send(reject, 'reject'),
    withdraw: send(withdraw, 'withdraw'),
  };
}

type StageValue = (typeof schema.application.$inferInsert)['stage'];

async function addApplication(
  args: Args,
  values: {
    candidateId: string;
    vacancyId: string;
    verticalId: string;
    positionId: string | null;
    ownerId: string;
    sourcerId: string;
  } & Partial<typeof schema.application.$inferInsert>,
) {
  const now = args.ctx.clock.now();
  const stage: StageValue = values.stage ?? 'NEW';
  const [row] = await args.ctx.db
    .insert(schema.application)
    .values({
      sourceType: 'DIRECT',
      stageEnteredAt: now,
      lastActivityAt: now,
      maxStageReached: stage === 'NEW' ? 1 : 2,
      ...(stage === 'REJECTED' || stage === 'WITHDRAWN'
        ? { closedAt: now }
        : {}),
      ...(stage === 'REJECTED' ? { closedReasonCode: 'DUPLICATE' } : {}),
      ...values,
    })
    .returning();
  return row!;
}

async function scenario(args: Args) {
  const w = await world(args);
  const colleague = await addUser(args, 'RECRUITER', w.verticalId);
  const candidateId = await addCandidate(args, {
    verticalId: w.verticalId,
    sourcerId: colleague.id,
  });
  const application = await addApplication(args, {
    candidateId,
    vacancyId: w.vacancyId,
    verticalId: w.verticalId,
    positionId: w.positionId,
    ownerId: args.user.id,
    sourcerId: colleague.id,
  });
  await recountStageCounts(args.ctx.db);
  return { ...w, colleague, candidateId, application };
}

const stored = async (args: Args, id: string) =>
  (
    await args.ctx.db
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!;

const eventsOf = (args: Args, applicationId: string) =>
  args.ctx.db
    .select()
    .from(schema.entityEvent)
    .where(eq(schema.entityEvent.applicationId, applicationId))
    .orderBy(asc(schema.entityEvent.id));

describe('POST /api/v1/applications/{id}/reject and /withdraw over HTTP [STORY-CAND-03-4, CAND-03, D142, T23, T24]', () => {
  it('keeps scoped rows and stage counts equal after real adds and closes [STORY-VAC-04-3, VIS-02]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const add = createRoute(args, w.head.identity);
      const ids: string[] = [];
      for (let index = 0; index < 4; index += 1) {
        const candidateId = await addCandidate(args, {
          verticalId: w.verticalId,
          sourcerId: args.user.id,
        });
        const response = await add({ candidateId, vacancyId: w.vacancyId });
        expect(response.status).toBe(201);
        ids.push(applicationSchema.parse(await response.json()).id);
      }
      const [rejected, withdrawn] = ids;
      if (!rejected || !withdrawn)
        throw new Error('Missing created applications');
      const close = routes(args, w.head.identity);
      expect(
        (
          await close.reject(rejected, {
            expectedVersion: 1,
            reasonCode: 'SALARY_MISMATCH',
          })
        ).status,
      ).toBe(200);
      expect(
        (await close.withdraw(withdrawn, { expectedVersion: 1 })).status,
      ).toBe(200);
      const ctx = {
        ...args.ctx,
        identity: w.head.identity,
        auth: await loadAuthContext(
          args.ctx.db,
          w.head.identity,
          args.ctx.clock,
        ),
      };
      const [counted, active, closed] = await Promise.all([
        getVacancyStageCounts(ctx, w.vacancyId),
        listVacancyApplicationPage(ctx, w.vacancyId, { state: 'active' }),
        listVacancyApplicationPage(ctx, w.vacancyId, { state: 'closed' }),
      ]);
      expect(counted.stages.map(({ stage, count }) => [stage, count])).toEqual(
        ACTIVE_APPLICATION_STAGES.map((stage) => [
          stage,
          active.items.filter((item) => item.stage === stage).length,
        ]),
      );
      expect(active.items).toHaveLength(2);
      expect(counted.closed).toBe(closed.items.length);
      expect(closed.items).toHaveLength(2);
      const history = await listVacancyHistoryPage(ctx, w.vacancyId, {});
      expect(history.items.map(({ type }) => type).sort()).toEqual([
        ...Array<string>(4).fill('application.created'),
        ...Array<string>(2).fill('application.stage_changed'),
      ]);
    });
  });

  it('rejects an application at NEW: stage, reason, closer, version, activity, counters, event with comment on the side row, audit', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const extra = await addCandidate(args, {
        verticalId: s.verticalId,
        sourcerId: args.user.id,
      });
      await addApplication(args, {
        candidateId: extra,
        vacancyId: s.vacancyId,
        verticalId: s.verticalId,
        positionId: s.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
      });
      await recountStageCounts(args.ctx.db);
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 2 });
      args.at(new Date('2026-11-16T09:30:00Z'));
      const now = args.ctx.clock.now();

      const response = await routes(args, args.identity).reject(
        s.application.id,
        {
          expectedVersion: 1,
          reasonCode: 'SALARY_MISMATCH',
          comment: 'Додали помилково',
        },
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(await response.json()).toMatchObject({
        id: s.application.id,
        stage: 'REJECTED',
        version: 2,
        ownerId: args.user.id,
        vacancyId: s.vacancyId,
      });

      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({
        stage: 'REJECTED',
        closedReasonCode: 'SALARY_MISMATCH',
        closedBy: args.user.id,
        version: 2,
        maxStageReached: 1,
      });
      expect(row.closedAt).toEqual(now);
      expect(row.stageEnteredAt).toEqual(now);
      expect(row.lastActivityAt).toEqual(now);
      const [candidate] = await args.ctx.db
        .select()
        .from(schema.candidate)
        .where(eq(schema.candidate.id, s.candidateId));
      expect(candidate!.lastActivityAt).toEqual(now);
      expect(candidate!.version).toBe(1);

      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 1, REJECTED: 1 });
      await recountStageCounts(args.ctx.db);
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 1, REJECTED: 1 });

      const events = await eventsOf(args, s.application.id);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'application.stage_changed',
        actorId: args.user.id,
        verticalId: s.verticalId,
        vacancyId: s.vacancyId,
        candidateId: s.candidateId,
        subjectType: 'application',
        subjectId: s.application.id,
        payload: {
          v: 1,
          from: 'NEW',
          to: 'REJECTED',
          reasonCode: 'SALARY_MISMATCH',
        },
      });
      expect(JSON.stringify(events[0]!.payload)).not.toContain('помилково');
      const [pii] = await args.ctx.db
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, events[0]!.id));
      expect(pii!.data).toEqual({ comment: 'Додали помилково' });
      const audits = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, s.application.id));
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: 'application.stage_changed',
        entityType: 'application',
        actorId: args.user.id,
        candidateId: s.candidateId,
        before: { stage: 'NEW', version: 1 },
        after: { stage: 'REJECTED', version: 2, reasonCode: 'SALARY_MISMATCH' },
      });
      expect(
        JSON.stringify(audits[0], (_key, value: unknown) =>
          typeof value === 'bigint' ? value.toString() : value,
        ),
      ).not.toContain('помилково');
    });
  });

  it('withdraws an application at NEW without a reason code and without a comment row', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const response = await routes(args, args.identity).withdraw(
        s.application.id,
        { expectedVersion: 1 },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        stage: 'WITHDRAWN',
        version: 2,
      });
      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({
        stage: 'WITHDRAWN',
        closedReasonCode: null,
        closedBy: args.user.id,
      });
      expect(row.closedAt).not.toBeNull();
      expect(await counts(args, s.vacancyId)).toEqual({ WITHDRAWN: 1, NEW: 0 });
      const [event] = await eventsOf(args, s.application.id);
      expect(event!.payload).toEqual({
        v: 1,
        from: 'NEW',
        to: 'WITHDRAWN',
      });
      expect(
        await args.ctx.db
          .select()
          .from(schema.entityEventPii)
          .where(eq(schema.entityEventPii.eventId, event!.id)),
      ).toHaveLength(0);
    });
  });

  it('frees the ROUTE-06 slot and returns the candidate to the reserve: the same position takes him again', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const second = await addVacancy(args, {
        verticalId: s.verticalId,
        positionId: s.positionId,
        createdBy: s.head.id,
      });
      const add = createRoute(args, s.head.identity);
      const blocked = await add({
        candidateId: s.candidateId,
        vacancyId: second,
      });
      expect(blocked.status).toBe(409);
      expect((await problem(blocked)).code).toBe('ACTIVE_APPLICATION_IN_GROUP');

      const closed = await routes(args, s.head.identity).withdraw(
        s.application.id,
        { expectedVersion: 1, comment: 'Помилка' },
      );
      expect(closed.status).toBe(200);
      expect(
        await args.ctx.db
          .select({ id: schema.application.id })
          .from(schema.application)
          .where(
            and(
              eq(schema.application.candidateId, s.candidateId),
              inArray(schema.application.stage, [...ACTIVE_APPLICATION_STAGES]),
            ),
          ),
      ).toHaveLength(0);

      const again = await add({
        candidateId: s.candidateId,
        vacancyId: second,
      });
      expect(again.status).toBe(201);
    });
  });

  it('lets the owner, a Head Recruiter of the vertical and an Admin close; the sourcer who is not the owner reads but gets 403 [ADR-021 B-5]', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const sourcerOnly = routes(args, s.colleague.identity);
      const body = { expectedVersion: 1, reasonCode: 'DUPLICATE' };

      const denied = await sourcerOnly.reject(s.application.id, body);
      expect(denied.status).toBe(403);
      expect((await problem(denied)).code).toBe('FORBIDDEN');
      expect((await stored(args, s.application.id)).stage).toBe('NEW');
      expect(
        (await sourcerOnly.withdraw(s.application.id, { expectedVersion: 1 }))
          .status,
      ).toBe(403);
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 1 });

      const byHead = await routes(args, s.head.identity).reject(
        s.application.id,
        body,
      );
      expect(byHead.status).toBe(200);
      expect((await stored(args, s.application.id)).closedBy).toBe(s.head.id);

      const other = await addApplication(args, {
        candidateId: await addCandidate(args, {
          verticalId: s.verticalId,
          sourcerId: s.colleague.id,
        }),
        vacancyId: s.vacancyId,
        verticalId: s.verticalId,
        positionId: s.positionId,
        ownerId: s.colleague.id,
        sourcerId: s.colleague.id,
      });
      await recountStageCounts(args.ctx.db);
      const byAdmin = await routes(args, admin.identity).withdraw(other.id, {
        expectedVersion: 1,
      });
      expect(byAdmin.status).toBe(200);
      expect((await stored(args, other.id)).closedBy).toBe(admin.id);
    });
  });

  it('answers 403 before the body is read for Team Lead, HR and Head HR, and 404 for Finance, whatever the body', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const roles = [
        ['TEAM_LEAD', 403],
        ['HR', 403],
        ['HEAD_HR', 403],
        ['FINANCE', 404],
      ] as const;
      for (const [role, status] of roles) {
        const user = await addUser(
          args,
          role,
          role === 'FINANCE' ? null : s.verticalId,
          { aal: 'aal2' },
        );
        const api = routes(args, user.identity);
        for (const response of [
          await api.reject(s.application.id, { expectedVersion: 1 }),
          await api.reject(s.application.id, {
            expectedVersion: 1,
            reasonCode: 'DUPLICATE',
          }),
          await api.withdraw(s.application.id, { unexpected: true }),
          await api.withdraw(s.application.id, { expectedVersion: 1 }, null),
        ])
          expect(response.status, role).toBe(status);
      }
      expect((await stored(args, s.application.id)).stage).toBe('NEW');
    });
  });

  it('answers one 404 for an application the caller cannot read, whatever the version, for an unknown and a deleted one [VIS-02, B-3]', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const stranger = await addUser(args, 'RECRUITER', s.verticalId);
      const crypto = await addVertical(args);
      const outsider = await addUser(args, 'HEAD_RECRUITER', crypto);
      const deleted = await addApplication(args, {
        candidateId: await addCandidate(args, {
          verticalId: s.verticalId,
          sourcerId: args.user.id,
        }),
        vacancyId: s.vacancyId,
        verticalId: s.verticalId,
        positionId: s.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        deletedAt: args.ctx.clock.now(),
        deletedBy: args.user.id,
        deleteReason: 'Тест',
      });
      const attempts: [string, Response][] = [
        [
          'not owner nor sourcer',
          await routes(args, stranger.identity).reject(s.application.id, {
            expectedVersion: 1,
            reasonCode: 'DUPLICATE',
          }),
        ],
        [
          'stale version out of scope',
          await routes(args, stranger.identity).reject(s.application.id, {
            expectedVersion: 99,
            reasonCode: 'DUPLICATE',
          }),
        ],
        [
          'other vertical',
          await routes(args, outsider.identity).withdraw(s.application.id, {
            expectedVersion: 1,
          }),
        ],
        [
          'unknown',
          await routes(args, args.identity).reject(randomUUID(), {
            expectedVersion: 1,
            reasonCode: 'DUPLICATE',
          }),
        ],
        [
          'deleted',
          await routes(args, args.identity).reject(deleted.id, {
            expectedVersion: 1,
            reasonCode: 'DUPLICATE',
          }),
        ],
      ];
      const bodies = new Set<string>();
      for (const [label, response] of attempts) {
        expect(response.status, label).toBe(404);
        const { requestId, ...rest } = await problem(response);
        expect(requestId).toEqual(expect.any(String));
        bodies.add(JSON.stringify(rest));
      }
      expect(bodies.size).toBe(1);
      expect((await stored(args, s.application.id)).stage).toBe('NEW');
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 1 });
    });
  });

  it('validates the reason: unknown, inactive, OTHER without a comment, and accepts OTHER with one [Q-69, Q-118]', async () => {
    await privileged.run(async (args) => {
      const s = await scenario(args);
      await args.ctx.db.insert(schema.rejectionReason).values({
        code: 'RETIRED_REASON',
        labelUk: 'Знята причина',
        isActive: false,
      });
      const api = routes(args, args.identity);
      const refused = async (body: unknown) => {
        const response = await api.reject(s.application.id, body);
        expect(response.status).toBe(400);
        return problem(response);
      };
      expect(
        (await refused({ expectedVersion: 1, reasonCode: 'NO_SUCH_REASON' }))
          .errors,
      ).toEqual([{ path: 'body.reasonCode', code: 'unknown_reason' }]);
      expect(
        (await refused({ expectedVersion: 1, reasonCode: 'RETIRED_REASON' }))
          .errors,
      ).toEqual([{ path: 'body.reasonCode', code: 'unknown_reason' }]);
      expect(
        (await refused({ expectedVersion: 1, reasonCode: 'OTHER' })).errors,
      ).toEqual([{ path: 'body.comment', code: 'required' }]);
      expect(
        (
          await refused({
            expectedVersion: 1,
            reasonCode: 'OTHER',
            comment: '   ',
          })
        ).errors,
      ).toEqual([{ path: 'body.comment', code: 'required' }]);
      expect((await stored(args, s.application.id)).stage).toBe('NEW');
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 1 });

      const accepted = await api.reject(s.application.id, {
        expectedVersion: 1,
        reasonCode: 'OTHER',
        comment: 'Не той профіль',
      });
      expect(accepted.status).toBe(200);
    });
  });

  it('refuses a malformed body with 400 field errors and writes nothing [strict body]', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, args.identity);
      for (const body of [
        {},
        { expectedVersion: 0, reasonCode: 'DUPLICATE' },
        { expectedVersion: 1, reasonCode: 'duplicate' },
        { expectedVersion: 1, reasonCode: 'DUPLICATE', stage: 'NEW' },
        { expectedVersion: 1, reasonCode: 'DUPLICATE', comment: 'a\u0007' },
      ])
        expect((await api.reject(s.application.id, body)).status).toBe(400);
      expect(
        (
          await api.withdraw(s.application.id, {
            expectedVersion: 1,
            reasonCode: 'DUPLICATE',
          })
        ).status,
      ).toBe(400);
      expect((await stored(args, s.application.id)).version).toBe(1);
    });
  });

  it('answers 409 INVALID_TRANSITION at every stage but NEW and for a closed application, 409 STALE_STATE for another version [PIPE-01]', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, args.identity);
      const stages: StageValue[] = [
        'IN_WORK',
        'SUBMITTED_TO_TL',
        'TL_INTERVIEW',
        'POLYGRAPH',
        'OFFER',
        'PROBATION',
        'REJECTED',
        'WITHDRAWN',
      ];
      for (const stage of stages) {
        const row = await addApplication(args, {
          candidateId: await addCandidate(args, {
            verticalId: s.verticalId,
            sourcerId: args.user.id,
          }),
          vacancyId: s.vacancyId,
          verticalId: s.verticalId,
          positionId: s.positionId,
          ownerId: args.user.id,
          sourcerId: args.user.id,
          stage,
          maxStageReached: 8,
        });
        const refused = await api.reject(row.id, {
          expectedVersion: 1,
          reasonCode: 'DUPLICATE',
        });
        expect(refused.status, stage).toBe(409);
        expect((await problem(refused)).code, stage).toBe('INVALID_TRANSITION');
        const withdrawn = await api.withdraw(row.id, { expectedVersion: 1 });
        expect(withdrawn.status, stage).toBe(409);
        expect((await stored(args, row.id)).stage, stage).toBe(stage);
      }
      const stale = await api.reject(s.application.id, {
        expectedVersion: 2,
        reasonCode: 'DUPLICATE',
      });
      expect(stale.status).toBe(409);
      expect((await problem(stale)).code).toBe('STALE_STATE');
      expect((await stored(args, s.application.id)).stage).toBe('NEW');
    });
  });

  it('closes once: the second request with the same version gets STALE_STATE, with the new version INVALID_TRANSITION, and nothing is written twice', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, args.identity);
      const first = await api.reject(s.application.id, {
        expectedVersion: 1,
        reasonCode: 'DUPLICATE',
      });
      expect(first.status).toBe(200);
      const same = await api.withdraw(s.application.id, { expectedVersion: 1 });
      expect(same.status).toBe(409);
      expect((await problem(same)).code).toBe('STALE_STATE');
      const fresh = await api.withdraw(s.application.id, {
        expectedVersion: 2,
      });
      expect(fresh.status).toBe(409);
      expect((await problem(fresh)).code).toBe('INVALID_TRANSITION');
      expect(await eventsOf(args, s.application.id)).toHaveLength(1);
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 0, REJECTED: 1 });
      expect((await stored(args, s.application.id)).version).toBe(2);
    });
  });

  it('replays by Idempotency-Key into one closing, refuses a reused key with another body or action, requires the key, and keeps no key of a refused request', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, args.identity);
      const body = { expectedVersion: 1, reasonCode: 'DUPLICATE' };
      const key = randomUUID();
      const first = await api.reject(s.application.id, body, key);
      expect(first.status).toBe(200);
      const replay = await api.reject(s.application.id, body, key);
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual(await first.json());
      expect(await eventsOf(args, s.application.id)).toHaveLength(1);
      expect(await counts(args, s.vacancyId)).toEqual({ NEW: 0, REJECTED: 1 });

      const changed = await api.reject(
        s.application.id,
        { ...body, reasonCode: 'OTHER', comment: 'Інша' },
        key,
      );
      expect(changed.status).toBe(409);
      expect((await problem(changed)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect((await api.reject(s.application.id, body, null)).status).toBe(400);

      const second = await scenario(args);
      const retryKey = randomUUID();
      const hidden = await routes(args, second.colleague.identity).reject(
        second.application.id,
        body,
        retryKey,
      );
      expect(hidden.status).toBe(403);
      const kept = await args.ctx.db
        .select({ key: schema.idempotencyKey.key })
        .from(schema.idempotencyKey)
        .where(eq(schema.idempotencyKey.key, retryKey));
      expect(kept).toHaveLength(0);
    });
  });

  it('limits closings to 30 candidate writes per user per minute with 429 RATE_LIMITED', async () => {
    await fixture.run(async (args) => {
      const api = routes(args, args.identity);
      for (let attempt = 0; attempt < 30; attempt++)
        expect(
          (await api.withdraw(randomUUID(), { expectedVersion: 1 })).status,
        ).toBe(404);
      const limited = await api.withdraw(randomUUID(), { expectedVersion: 1 });
      expect(limited.status).toBe(429);
      expect((await problem(limited)).code).toBe('RATE_LIMITED');
    });
  });

  it('grants the runtime role UPDATE on the closing columns only', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await expect(
        args.ctx.db.transaction((tx) =>
          tx
            .update(schema.application)
            .set({ ownerId: args.user.id })
            .where(eq(schema.application.id, s.application.id)),
        ),
      ).rejects.toThrow();
    });
  });
});
